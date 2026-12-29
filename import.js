// Membaca file audio jadi data lagu: judul, artis, cover, warna, lirik.
import { parseBlob } from './vendor/music-metadata.js';

const AUDIO = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|weba)$/i;
export const isAudio = f => AUDIO.test(f.name) || f.type.startsWith('audio/');
export const isLrc = f => /\.lrc$/i.test(f.name);
export const baseName = name => name.replace(/\.[^.]+$/, '');
export const songId = f => `${f.name}|${f.size}`;

// "[01:23.45] teks" -> [{ t: 83.45, text }]. Tanpa penanda waktu -> teks biasa.
export function parseLrc(src) {
  const lines = [];
  for (const line of src.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const text = line.replace(/\[\d+:[^\]]*\]/g, '').replace(/<\d+:[^>]*>/g, '').trim();
    for (const [, m, s] of stamps) lines.push({ t: m * 60 + Number(s.replace(':', '.')), text });
  }
  return lines.length ? lines.sort((a, b) => a.t - b.t) : src.trim() || null;
}

// Mengecilkan cover (aslinya bisa beberapa MB) dan mengambil warna dominannya.
async function readCover(picture) {
  const bmp = await createImageBitmap(new Blob([picture.data], { type: picture.format }));
  const scale = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const cover = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.86));

  const tiny = document.createElement('canvas');
  tiny.width = tiny.height = 24;
  const ctx = tiny.getContext('2d');
  ctx.drawImage(bmp, 0, 0, 24, 24);
  bmp.close();
  return { cover, hue: dominantHue(ctx.getImageData(0, 0, 24, 24).data) };
}

// Hue terbanyak, dibobot kejenuhan. null kalau gambarnya hitam putih.
function dominantHue(px) {
  const bins = new Float32Array(24);
  let total = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (d < 24) continue;
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    bins[Math.floor(h * 4) % 24] += d;
    total += d;
  }
  return total < 24 * 24 * 6 ? null : bins.indexOf(Math.max(...bins)) * 15 + 7;
}

export const hashHue = s => [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 7);

export async function readSong(file) {
  const base = baseName(file.name);
  // Tebakan dari nama file "Artis - Judul", dipakai kalau tag-nya kosong.
  const dash = base.replace(/_/g, ' ').match(/^(?:\d+[\s.-]+)?(.+?) - (.+)$/);
  let common = {}, format = {};
  try {
    ({ common, format } = await parseBlob(file, { duration: true }));
  } catch (err) {
    console.warn('Tag tidak terbaca:', file.name, err);
  }
  const artist = common.artist || dash?.[1] || 'Artis tidak dikenal';
  const album = common.album || '';
  const song = {
    id: songId(file), base,
    title: common.title || dash?.[2] || base,
    artist, album,
    albumArtist: common.albumartist || artist,
    disc: common.disk?.no || 0, track: common.track?.no || 0,
    duration: format.duration || 0,
    added: Date.now(), fav: false, plays: 0,
    cover: null, hue: null, lyrics: null,
  };
  if (common.picture?.[0]) {
    try { Object.assign(song, await readCover(common.picture[0])); }
    catch (err) { console.warn('Cover tidak terbaca:', file.name, err); }
  }
  song.hue ??= hashHue(album || artist);

  const lyr = common.lyrics?.[0];
  if (lyr?.syncText?.length) song.lyrics = lyr.syncText.map(l => ({ t: (l.timestamp || 0) / 1000, text: l.text }));
  else if (lyr?.text) song.lyrics = parseLrc(lyr.text);
  return song;
}
