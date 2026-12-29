// Sumber musik online dan lirik. Semua memakai API resmi yang boleh dipanggil dari browser.
import { hashHue, parseLrc } from './import.js';

const APP = 'app_name=Senandung';
const enc = encodeURIComponent;
const https = u => typeof u === 'string' && u.startsWith('https://') ? u : null;

async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, body: await res.json().catch(() => null) });
  return res.json();
}

// Bentuknya sama dengan lagu dari file, supaya antrean dan playlist bisa mencampur keduanya.
const track = t => ({
  base: t.title, album: '', albumArtist: t.artist, disc: 0, track: 0, duration: 0,
  added: Date.now(), fav: false, plays: 0, cover: null, lyrics: null, hue: hashHue(t.artist), ...t,
});

/* ---------- Audius: musisi independen ---------- */

const audiusTracks = res => (res.data || [])
  .filter(t => t.is_streamable !== false && t.access?.stream !== false)
  .map(t => track({
    id: `audius:${t.id}`, source: 'audius', from: 'Audius',
    title: t.title, artist: t.user?.name || 'Audius', duration: t.duration || 0,
    cover: https(t.artwork?.['480x480']),
    stream: `https://api.audius.co/v1/tracks/${enc(t.id)}/stream?${APP}`,
    link: t.permalink ? `https://audius.co${t.permalink}` : null,
  }));
const audiusSearch = async q => audiusTracks(await json(`https://api.audius.co/v1/tracks/search?query=${enc(q)}&limit=20&${APP}`));
export const audiusTrending = async (genre = '') =>
  audiusTracks(await json(`https://api.audius.co/v1/tracks/trending?time=week&limit=20${genre && `&genre=${enc(genre)}`}&${APP}`));

/* ---------- Jamendo lewat Openverse: lagu berlisensi Creative Commons ---------- */

const jamendoSearch = async q => (await json(`https://api.openverse.org/v1/audio/?q=${enc(q)}&source=jamendo&page_size=20`)).results
  .filter(t => https(t.url))
  .map(t => track({
    id: `jamendo:${t.id}`, source: 'jamendo',
    from: `Jamendo · CC ${String(t.license).toUpperCase()}`,
    title: t.title, artist: t.creator || 'Jamendo', album: t.audio_set?.title || '',
    duration: (t.duration || 0) / 1000, cover: https(t.thumbnail), stream: t.url, link: https(t.foreign_landing_url),
  }));

/* ---------- Internet Archive: konser dan rekaman lama, per album ---------- */

const archiveCover = id => `https://archive.org/services/img/${enc(id)}`;
const first = v => Array.isArray(v) ? v[0] : v;

export async function archiveSearch(q) {
  const clean = q.replace(/[^\p{L}\p{N} ]/gu, ' ').trim();
  if (!clean) return [];
  const query = `(title:(${clean}) OR creator:(${clean})) AND mediatype:audio AND format:MP3`;
  const res = await json(`https://archive.org/advancedsearch.php?q=${enc(query)}&fl[]=identifier&fl[]=title&fl[]=creator&sort[]=${enc('downloads desc')}&rows=12&output=json`);
  return res.response.docs.map(d => ({ id: d.identifier, title: first(d.title) || d.identifier, artist: first(d.creator) || 'Internet Archive', cover: archiveCover(d.identifier) }));
}

const seconds = v => String(v || 0).split(':').reduce((t, x) => t * 60 + Number(x), 0) || 0;

export async function archiveAlbum(id) {
  const res = await json(`https://archive.org/metadata/${enc(id)}`);
  const album = first(res.metadata?.title) || id, artist = first(res.metadata?.creator) || 'Internet Archive';
  // Satu lagu sering punya beberapa versi MP3; ambil VBR kalau ada.
  const best = new Map();
  for (const f of res.files || []) {
    if (!/\.mp3$/i.test(f.name)) continue;
    const key = f.original || f.name;
    if (!best.has(key) || /VBR/.test(f.format)) best.set(key, f);
  }
  const tracks = [...best.values()].map((f, i) => track({
    id: `archive:${id}/${f.name}`, source: 'archive', from: 'Internet Archive',
    title: f.title || f.name.replace(/^.*\/|\.mp3$/gi, ''), artist: first(f.creator || f.artist) || artist, albumArtist: artist, album,
    track: parseInt(f.track, 10) || i + 1, duration: seconds(f.length), cover: archiveCover(id),
    stream: `https://archive.org/download/${enc(id)}/${f.name.split('/').map(enc).join('/')}`,
    link: `https://archive.org/details/${enc(id)}`,
  }));
  return { title: album, artist, tracks };
}

/* ---------- YouTube: pencarian resmi, diputar di pemutar resmi ---------- */

export const youtubeKey = {
  get: () => localStorage.getItem('youtube-key') || '',
  set: v => v ? localStorage.setItem('youtube-key', v) : localStorage.removeItem('youtube-key'),
};
const yt = (path, params) => json(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: youtubeKey.get() })}`);
const isoSeconds = iso => {
  const [, d, h, m, s] = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || [];
  return (d | 0) * 86400 + (h | 0) * 3600 + (m | 0) * 60 + (s | 0);
};
const youtubeTracks = items => items
  .filter(v => v.status?.embeddable !== false && v.contentDetails?.duration !== 'P0D')
  .map(v => track({
    id: `youtube:${v.id}`, source: 'youtube', from: 'YouTube', video: v.id,
    title: v.snippet.title, artist: v.snippet.channelTitle.replace(/ - Topic$/, ''),
    duration: isoSeconds(v.contentDetails?.duration),
    cover: https((v.snippet.thumbnails?.high || v.snippet.thumbnails?.medium)?.url),
    link: `https://www.youtube.com/watch?v=${v.id}`,
  }));

export async function youtubeSearch(q) {
  const found = await yt('search', { part: 'id', type: 'video', videoEmbeddable: 'true', videoCategoryId: '10', regionCode: 'ID', maxResults: '25', q });
  const ids = found.items.map(i => i.id.videoId);
  if (!ids.length) return [];
  const { items } = await yt('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') });
  return youtubeTracks(items.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)));
}
export const youtubePopular = async () =>
  youtubeTracks((await yt('videos', { part: 'snippet,contentDetails,status', chart: 'mostPopular', videoCategoryId: '10', regionCode: 'ID', maxResults: '25' })).items);

export function youtubeError(err) {
  const why = err.body?.error?.errors?.[0]?.reason || '';
  if (/quota|rateLimit/i.test(why)) return 'Jatah pencarian YouTube hari ini habis. Coba lagi besok.';
  if (err.status === 400 || err.status === 403) return 'Kunci YouTube ditolak. Periksa lagi kuncinya di Pengaturan.';
  return 'YouTube tidak bisa dihubungi.';
}

export const SOURCES = [['audius', 'Audius', audiusSearch], ['jamendo', 'Jamendo', jamendoSearch]];

/* ---------- Lirik dari LRCLIB ---------- */

// "Tulus - Hati-Hati di Jalan (Official Lyric Video)" -> { artist: 'Tulus', title: 'Hati-Hati di Jalan' }
export function cleanTitle(s) {
  let title = s.title, artist = s.artist.replace(/VEVO$|\s*Official$/i, '').trim();
  if (s.source === 'youtube') {
    title = title.replace(/[([][^)\]]*(official|video|lyric|lirik|audio|visuali[sz]er|\bmv\b|\bhd\b|\b4k\b|remaster|live)[^)\]]*[)\]]/gi, '')
      .replace(/\|.*$/, '').replace(/\s+(official\s+)?(music|lyrics?)\s+video.*$/i, '');
    const parts = title.split(/\s+[-–—]\s+/);
    if (parts.length > 1) { artist = parts[0]; title = parts.slice(1).join(' - '); }
  }
  title = title.replace(/[([]\s*(feat|ft)\b[^)\]]*[)\]]|\s+(feat|ft)\.?\s.*$/gi, '').replace(/^["“']|["”']$/g, '');
  return { title: title.trim() || s.title, artist: artist.trim() };
}

// Hasil: array baris berwaktu, teks biasa, atau null.
export async function findLyrics(s) {
  const { title, artist } = cleanTitle(s);
  const known = artist && artist !== 'Artis tidak dikenal';
  let list = known ? await json(`https://lrclib.net/api/search?track_name=${enc(title)}&artist_name=${enc(artist)}`) : [];
  if (!list.length) {
    // Cadangan: pencarian bebas, tapi judulnya harus benar-benar sama.
    const flat = x => String(x).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    list = (await json(`https://lrclib.net/api/search?q=${enc(known ? `${title} ${artist}` : title)}`))
      .filter(l => flat(l.trackName) === flat(title) && (!s.duration || Math.abs(l.duration - s.duration) < 15));
  }
  const off = l => s.duration ? Math.abs(l.duration - s.duration) : 0;
  list.sort((a, b) => off(a) - off(b));
  // Lirik berwaktu cuma pas kalau panjang rekamannya hampir sama.
  const synced = list.find(l => l.syncedLyrics && off(l) <= (s.source === 'youtube' ? 8 : 4));
  if (synced) return parseLrc(synced.syncedLyrics);
  const plain = list.find(l => l.plainLyrics);
  return plain ? plain.plainLyrics.trim() : null;
}
