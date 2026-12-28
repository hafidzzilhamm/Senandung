import * as db from './db.js';
import { readSong, isAudio, isLrc, parseLrc, baseName, songId } from './import.js';

const $ = s => document.querySelector(s);
const audio = $('#audio');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = n => `<svg><use href="#i-${n}"/></svg>`;
const cmp = new Intl.Collator('id', { numeric: true, sensitivity: 'base' }).compare;
const time = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const songs = new Map();
const playlists = new Map();
const saved = JSON.parse(localStorage.getItem('player') || '{}');
// queue = urutan putar, order = urutan asli sebelum diacak
const p = { queue: [], order: [], pos: -1, shuffle: false, repeat: 'off', ...saved.p };
let ctx = [];          // id lagu di daftar utama layar ini
let shelves = {};      // id lagu per rak di beranda
let route = '#home';
let pane = 'cover';
let sleepAt = 0;       // waktu berhenti (ms), atau 'end' = setelah lagu ini
let importing = false;

const current = () => songs.get(p.queue[p.pos]);

/* ---------- Tampilan ---------- */

const urls = new WeakMap();
function coverUrl(blob) {
  if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
  return urls.get(blob);
}
const art = s => `<div class="art" style="--h:${Number(s?.hue ?? 165)}">${
  s?.cover ? `<img src="${coverUrl(s.cover)}" alt="" loading="lazy">` : ''}</div>`;

const row = (s, i, act = 'play', shelf = '') => `
  <li class="row${s === current() && (act === 'play' || i === p.pos) ? ' current' : ''}" data-song="${esc(s.id)}">
    <button class="row-main" data-act="${act}" data-i="${i}" data-shelf="${shelf}">
      ${art(s)}<div class="txt"><b>${esc(s.title)}</b><span>${esc(s.artist)}</span></div>
      <span class="dur">${s.duration ? time(s.duration) : ''}</span>
    </button>
    ${act === 'play'
      ? `<button class="icon" data-act="menu" data-id="${esc(s.id)}" aria-label="Opsi untuk ${esc(s.title)}">${icon('more')}</button>`
      : `<button class="icon" data-act="unqueue" data-i="${i}" aria-label="Keluarkan ${esc(s.title)} dari antrean">${icon('close')}</button>`}
  </li>`;

function songList(list) {
  ctx = list.map(s => s.id);
  return `<ul>${list.map((s, i) => row(s, i)).join('')}</ul>`;
}
const playActs = extra => `<div class="acts">
  <button class="pill main" data-act="play" data-i="0">${icon('play')}Putar</button>
  <button class="pill" data-act="play-shuffled">${icon('shuffle')}Acak</button>${extra || ''}</div>`;
const back = (href, label) => `<a class="back" href="${href}">${icon('back')}${label}</a>`;
const heading = (title, sub, s) => `<div class="head">${s ? art(s) : ''}<div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div></div>`;
const count = n => `${n} lagu`;

const allSongs = () => [...songs.values()].sort((a, b) => cmp(a.title, b.title));
const albumKey = s => `${s.albumArtist}\n${s.album}`;
const byTrack = (a, b) => cmp(a.album, b.album) || a.disc - b.disc || a.track - b.track || cmp(a.title, b.title);

function group(keyOf) {
  const m = new Map();
  for (const s of songs.values()) {
    const k = keyOf(s);
    m.has(k) ? m.get(k).push(s) : m.set(k, [s]);
  }
  return m;
}
const card = (href, s, title, sub) =>
  `<a href="${href}">${art(s)}<div class="txt"><b>${esc(title)}</b><span>${esc(sub)}</span></div></a>`;
const withCover = list => list.find(s => s.cover) || list[0];

// Playlist otomatis + buatan sendiri
const AUTO = {
  fav: ['Favorit', () => allSongs().filter(s => s.fav)],
  recent: ['Baru ditambahkan', () => [...songs.values()].sort((a, b) => b.added - a.added).slice(0, 100)],
  top: ['Paling sering diputar', () => [...songs.values()].filter(s => s.plays).sort((a, b) => b.plays - a.plays).slice(0, 50)],
};
const playlistSongs = id => AUTO[id] ? AUTO[id][1]() : (playlists.get(id)?.songs || []).map(x => songs.get(x)).filter(Boolean);

// Rak geser di beranda. Daftar id-nya disimpan supaya tombol putar tahu antreannya.
const shelf = (title, inner, cls = '', href = '') => inner && `<section class="block">
  <h2>${href ? `<a href="${href}">${title}${icon('back')}</a>` : title}</h2><div class="shelf ${cls}">${inner}</div></section>`;
function songCards(name, list) {
  shelves[name] = list.map(s => s.id);
  return list.map((s, i) => `<button data-act="play" data-shelf="${name}" data-i="${i}">${art(s)}<div class="txt"><b>${esc(s.title)}</b><span>${esc(s.artist)}</span></div></button>`).join('');
}
const luck = new Map();   // urutan acak yang tetap sama selama aplikasi terbuka
const lucky = s => luck.get(s.id) ?? luck.set(s.id, Math.random()).get(s.id);

function home() {
  const h = new Date().getHours();
  const hello = h < 4 ? 'malam' : h < 11 ? 'pagi' : h < 15 ? 'siang' : h < 18 ? 'sore' : 'malam';
  const list = [...songs.values()];
  const recent = list.filter(s => s.last).sort((a, b) => b.last - a.last).slice(0, 12);
  // Yang sering diputar dan favorit lebih mungkin muncul, sisanya acak.
  const score = s => lucky(s) + (s.fav ? 0.4 : 0) + Math.min(s.plays, 10) * 0.04;
  const quick = [...list].sort((a, b) => score(b) - score(a)).slice(0, 20);
  shelves.quick = quick.map(s => s.id);
  shelves.all = shuffled(list.map(s => s.id));
  const albums = [...group(albumKey)].filter(([, l]) => l[0].album).sort((a, b) => lucky(b[1][0]) - lucky(a[1][0])).slice(0, 12);
  const artists = [...group(s => s.artist)].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
  return `<h1>Selamat ${hello}</h1>
    <div class="chips"><button data-act="play" data-shelf="all" data-i="0">Acak semua</button>
      ${Object.entries(AUTO).map(([id, [t]]) => `<a href="#playlist/${id}">${t}</a>`).join('')}</div>`
    + shelf('Terakhir diputar', songCards('recent', recent), 'large')
    + shelf('Pilihan cepat', quick.map((s, i) => row(s, i, 'play', 'quick')).join(''), 'quick')
    + shelf('Album untukmu', albums.map(([k, l]) => card(`#album/${encodeURIComponent(k)}`, withCover(l), l[0].album, l[0].albumArtist)).join(''), '', '#albums')
    + shelf('Artis', artists.map(([k, l]) => card(`#artist/${encodeURIComponent(k)}`, withCover(l), k, count(l.length))).join(''), 'round', '#artists')
    + shelf('Baru ditambahkan', songCards('fresh', AUTO.recent[1]().slice(0, 12)), '', '#playlist/recent');
}

function render() {
  const view = $('#view');
  const [name, arg] = [route.slice(1).split('/')[0], decodeURIComponent(route.split('/').slice(1).join('/'))];
  const q = $('#search').value.trim().toLowerCase();
  const tab = { album: 'albums', artist: 'artists', playlist: 'playlists' }[name] || name;
  for (const a of $('#nav').children) a.toggleAttribute('aria-current', a.hash === `#${tab}`);
  $('#top').hidden = !songs.size;
  ctx = [];
  shelves = {};

  if (!songs.size) {
    view.innerHTML = `<div class="empty"><h1>Musikmu, di aplikasimu.</h1>
      <p>Pilih file lagu dari perangkat ini. Lagunya disimpan di dalam aplikasi, tidak dikirim ke mana pun, dan bisa diputar tanpa internet.</p>
      <button class="pill main" data-act="add">${icon('plus')}Tambah lagu</button></div>`;
  } else if (q) {
    const words = q.split(/\s+/);
    const found = allSongs().filter(s => {
      const hay = `${s.title} ${s.artist} ${s.album}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
    view.innerHTML = found.length ? songList(found) : `<p class="note">Tidak ada lagu yang cocok dengan “${esc(q)}”.</p>`;
  } else if (name === 'home') {
    view.innerHTML = home();
  } else if (name === 'albums') {
    const groups = [...group(albumKey)].filter(([, l]) => l[0].album).sort((a, b) => cmp(a[1][0].album, b[1][0].album));
    view.innerHTML = heading('Album', `${groups.length} album`) + (groups.length
      ? `<div class="grid">${groups.map(([k, l]) => card(`#album/${encodeURIComponent(k)}`, withCover(l), l[0].album, l[0].albumArtist)).join('')}</div>`
      : '<p class="note">Lagu-lagumu belum punya info album.</p>');
  } else if (name === 'artists') {
    const groups = [...group(s => s.artist)].sort((a, b) => cmp(a[0], b[0]));
    view.innerHTML = heading('Artis', `${groups.length} artis`)
      + `<div class="grid round">${groups.map(([k, l]) => card(`#artist/${encodeURIComponent(k)}`, withCover(l), k, count(l.length))).join('')}</div>`;
  } else if (name === 'album' || name === 'artist') {
    const list = (group(name === 'album' ? albumKey : s => s.artist).get(arg) || []).sort(byTrack);
    if (!list.length) return location.replace(`#${tab}`);
    view.innerHTML = back(`#${tab}`, name === 'album' ? 'Album' : 'Artis')
      + (name === 'album' ? heading(list[0].album, `${list[0].albumArtist}, ${count(list.length)}`, withCover(list)) : heading(arg, count(list.length)))
      + playActs() + songList(list);
  } else if (name === 'playlists') {
    const item = (id, title) => {
      const l = playlistSongs(id);
      return card(`#playlist/${id}`, withCover(l), title, count(l.length));
    };
    view.innerHTML = heading('Playlist', `${playlists.size} buatanmu`)
      + `<div class="acts"><button class="pill" data-act="new-playlist">${icon('plus')}Playlist baru</button></div><div class="grid">`
      + Object.entries(AUTO).map(([id, [t]]) => item(id, t)).join('')
      + [...playlists.values()].sort((a, b) => cmp(a.name, b.name)).map(x => item(x.id, x.name)).join('') + '</div>';
  } else if (name === 'playlist') {
    const mine = playlists.get(arg);
    if (!mine && !AUTO[arg]) return location.replace('#playlists');
    const list = playlistSongs(arg);
    view.innerHTML = back('#playlists', 'Playlist') + heading(mine?.name || AUTO[arg][0], count(list.length))
      + (list.length ? playActs(mine && '<button class="pill" data-act="edit-playlist">Atur</button>')
        : `<p class="note">Masih kosong. ${arg === 'fav' ? 'Ketuk ikon hati di pemutar untuk mengisinya.' : arg === 'top' ? 'Terisi sendiri setelah kamu memutar lagu.' : 'Buka menu titik tiga di samping lagu untuk mengisinya.'}</p>`
          + (mine ? '<button class="pill" data-act="edit-playlist">Atur</button>' : ''))
      + songList(list);
  } else {
    view.innerHTML = heading('Lagu', count(songs.size)) + playActs() + songList(allSongs());
  }
}

function markCurrent() {
  for (const li of document.querySelectorAll('#view .row')) li.classList.toggle('current', li.dataset.song === current()?.id);
}

/* ---------- Pemutar ---------- */

let backdropOf = null;
function renderPlayer() {
  const s = current();
  document.documentElement.classList.toggle('has-song', !!s);
  $('#mini').hidden = !s;
  if (!s) {
    document.title = 'Senandung';
    if (location.hash === '#now') location.replace(route);
    return;
  }
  document.documentElement.style.setProperty('--hue', s.hue);
  if (backdropOf !== s) {
    backdropOf = s;
    for (const el of document.querySelectorAll('.backdrop')) el.innerHTML = s.cover ? `<img src="${coverUrl(s.cover)}" alt="">` : '';
  }
  $('#now-thumb').innerHTML = art(s);
  document.title = `${s.title} · ${s.artist}`;
  $('#mini-open').innerHTML = `${art(s)}<div class="txt"><b>${esc(s.title)}</b><span>${esc(s.artist)}</span></div>`;
  $('#now-title').textContent = s.title;
  $('#now-artist').textContent = s.album ? `${s.artist} · ${s.album}` : s.artist;
  $('#now-fav').classList.toggle('on', s.fav);
  $('#now-fav').ariaPressed = s.fav;
  $('#shuffle').classList.toggle('on', p.shuffle);
  $('#shuffle').ariaPressed = p.shuffle;
  $('#repeat').classList.toggle('on', p.repeat !== 'off');
  $('#repeat').classList.toggle('one', p.repeat === 'one');
  $('#repeat').ariaLabel = { off: 'Ulangi: mati', all: 'Ulangi semua', one: 'Ulangi satu lagu' }[p.repeat];
  $('#sleep').classList.toggle('on', !!sleepAt);
  markCurrent();
  renderPane();
  renderTime();
}

let lyricEl = null;
function renderPane() {
  const s = current(), el = $('#pane');
  if (!s || $('#now').hidden) return;
  for (const b of document.querySelectorAll('.extras [data-pane]')) b.ariaPressed = b.dataset.pane === pane;
  $('#now').dataset.pane = pane;
  lyricEl = null;
  if (pane === 'cover') el.innerHTML = art(s);
  else if (pane === 'queue') {
    const keep = el.scrollTop;
    el.innerHTML = `<ul class="queue">${p.queue.map((id, i) => songs.has(id) ? row(songs.get(id), i, 'jump') : '').join('')}</ul>`;
    el.scrollTop = keep;
  } else {
    el.innerHTML = Array.isArray(s.lyrics)
      ? `<div class="lyrics">${s.lyrics.map(l => `<button data-act="seek-to" data-t="${Number(l.t)}">${esc(l.text) || '♪'}</button>`).join('')}</div>`
      : s.lyrics ? `<div class="lyrics plain">${esc(s.lyrics)}</div>`
      : `<p class="note">Belum ada lirik. Tambahkan file <b>${esc(s.base)}.lrc</b> lewat tombol Tambah, dan liriknya akan berjalan mengikuti lagu.</p>`;
    el.scrollTop = 0;
    renderTime();
  }
}

let seeking = false;
function renderTime() {
  const s = current();
  if (!s) return;
  const t = seeking ? Number($('#seek').value) : audio.currentTime;
  const d = Number.isFinite(audio.duration) ? audio.duration : s.duration;
  const f = d ? Math.min(1, t / d) : 0;
  const seek = $('#seek');
  seek.max = d || 1;
  if (!seeking) seek.value = t;
  seek.ariaValueText = `${time(t)} dari ${time(d)}`;
  seek.style.setProperty('--p', `${f * 100}%`);
  $('#t-now').textContent = time(t);
  $('#t-all').textContent = time(d);
  $('#mini-bar').style.transform = `scaleX(${f})`;

  if (pane === 'lyrics' && Array.isArray(s.lyrics) && !$('#now').hidden) {
    const el = $('.lyrics')?.children[s.lyrics.findLastIndex(l => l.t <= t + 0.15)] || null;
    if (el !== lyricEl) {
      lyricEl?.classList.remove('on');
      lyricEl = el;
      if (el) {
        el.classList.add('on');
        const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
        $('#pane').scrollTo({ top: el.offsetTop - $('#pane').offsetTop - $('#pane').clientHeight * 0.35, behavior: calm ? 'auto' : 'smooth' });
      }
    }
  }
}

function save() {
  localStorage.setItem('player', JSON.stringify({ p, t: audio.currentTime }));
}

const nextPos = () => p.pos + 1 < p.queue.length ? p.pos + 1 : p.repeat === 'all' ? 0 : -1;

// File lagu berikutnya diambil duluan, supaya pindah lagu tetap lancar saat layar HP mati.
let ready = null;
async function prepareNext() {
  const id = p.queue[nextPos()];
  if (!id || ready?.id === id) return;
  const file = await db.get('files', id);
  if (file) ready = { id, file };
}

let loadNo = 0;
let wantPlay = false;
let failures = 0;
async function load(pos, { play = true, at = 0 } = {}) {
  const no = ++loadNo;
  p.pos = pos;
  wantPlay = play;
  const s = current();
  audio.pause();
  renderPlayer();
  if (!s) return;
  const file = ready?.id === s.id ? ready.file : await db.get('files', s.id);
  if (no !== loadNo) return;            // pengguna sudah pindah lagu lagi
  if (!file) return toast(`File “${s.title}” tidak ditemukan`);
  const old = audio.src;
  audio.src = URL.createObjectURL(file);
  if (old) URL.revokeObjectURL(old);
  if (at) audio.currentTime = at;
  counted = false;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: s.title, artist: s.artist, album: s.album,
      artwork: s.cover ? [{ src: coverUrl(s.cover), type: s.cover.type }] : [],
    });
  }
  if (play) start();
  save();
  prepareNext();
}

function start() {
  // Format yang tidak didukung ditangani di event 'error'.
  audio.play().catch(err => ['AbortError', 'NotSupportedError'].includes(err.name) || console.warn(err));
}

function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function playList(ids, i) {
  if (!ids.length) return;
  p.order = [...ids];
  p.queue = p.shuffle ? [ids[i], ...shuffled(ids.filter((_, k) => k !== i))] : [...ids];
  load(p.shuffle ? 0 : i);
}

function next(auto = false) {
  if (auto && p.repeat === 'one') { audio.currentTime = 0; return start(); }
  const n = nextPos();
  if (n >= 0) load(n);
  else load(0, { play: false });
}
function prev() {
  if (audio.currentTime > 4 || p.pos <= 0) audio.currentTime = 0;
  else load(p.pos - 1);
}
function toggle() {
  if (!current()) return;
  audio.paused ? start() : audio.pause();
}

function toggleShuffle() {
  const id = p.queue[p.pos];
  p.shuffle = !p.shuffle;
  if (p.shuffle) {
    p.queue = [id, ...shuffled(p.queue.filter((_, i) => i !== p.pos))];
    p.pos = 0;
  } else {
    p.queue = [...p.order];
    p.pos = Math.max(0, p.queue.indexOf(id));
  }
  queueChanged();
}
function queueChanged() { save(); renderPlayer(); prepareNext(); }

function enqueue(id, soon) {
  if (!current()) return playList([id], 0);
  p.queue.splice(soon ? p.pos + 1 : p.queue.length, 0, id);
  const at = p.order.indexOf(p.queue[p.pos]);
  p.order.splice(soon ? at + 1 : p.order.length, 0, id);
  queueChanged();
  toast(soon ? 'Diputar setelah ini' : 'Masuk antrean');
}

function unqueue(i) {
  const [id] = p.queue.splice(i, 1);
  const o = p.order.indexOf(id);
  if (o >= 0) p.order.splice(o, 1);
  if (i < p.pos) p.pos--;
  else if (i === p.pos) {
    const playing = !audio.paused;
    if (!p.queue.length) { p.pos = -1; stopAudio(); }
    else return load(Math.min(i, p.queue.length - 1), { play: playing });
  }
  queueChanged();
}
function stopAudio() {
  loadNo++;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

let counted = false;
audio.addEventListener('timeupdate', () => {
  renderTime();
  if (typeof sleepAt === 'number' && sleepAt && Date.now() >= sleepAt) { sleepAt = 0; audio.pause(); renderPlayer(); }
  const s = current();
  if (s && !counted && audio.currentTime > Math.min(30, (audio.duration || 60) / 2)) {
    counted = true;
    s.plays++;
    s.last = Date.now();
    db.put('songs', s);
  }
});
audio.addEventListener('ended', () => {
  if (sleepAt === 'end') {
    sleepAt = 0;
    const n = nextPos();
    return load(n < 0 ? 0 : n, { play: false });
  }
  next(true);
});
audio.addEventListener('error', () => {
  if (!audio.hasAttribute('src')) return;
  toast(`“${current()?.title}” tidak bisa diputar, dilewati`);
  // Lanjut ke lagu berikutnya, kecuali seantrean memang rusak semua.
  if (wantPlay && nextPos() >= 0 && ++failures < p.queue.length) next();
});
audio.addEventListener('playing', () => { failures = 0; });
for (const ev of ['play', 'pause']) audio.addEventListener(ev, () => {
  document.documentElement.classList.toggle('playing', !audio.paused);
  for (const b of document.querySelectorAll('[data-act=toggle]')) {
    b.innerHTML = icon(audio.paused ? 'play' : 'pause');
    b.ariaLabel = audio.paused ? 'Putar' : 'Jeda';
  }
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
  save();
});
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => document.hidden && save());

if ('mediaSession' in navigator) {
  const on = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* aksi tidak didukung */ } };
  on('play', start);
  on('pause', () => audio.pause());
  on('nexttrack', () => next());
  on('previoustrack', prev);
  on('seekto', e => { audio.currentTime = e.seekTime; });
  const report = () => {
    if (Number.isFinite(audio.duration)) navigator.mediaSession.setPositionState?.({
      duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate });
  };
  for (const ev of ['loadedmetadata', 'seeked', 'play']) audio.addEventListener(ev, report);
}

const seek = $('#seek');
seek.addEventListener('input', () => { seeking = true; renderTime(); });
seek.addEventListener('change', () => { audio.currentTime = Number(seek.value); seeking = false; renderTime(); });

const volume = $('#volume');
function setVolume(v) {
  audio.volume = volume.value = v;
  volume.style.setProperty('--p', `${v * 100}%`);
  localStorage.setItem('volume', v);
}
volume.addEventListener('input', () => setVolume(volume.value));
setVolume(localStorage.getItem('volume') ?? 1);

// Geser: ke bawah menutup pemutar, ke samping (di cover) pindah lagu.
let touch = null;
$('#now').addEventListener('touchstart', e => {
  const free = pane === 'cover' && e.target.closest('#pane');
  touch = e.touches.length === 1 && (free || e.target.closest('#now header, #title')) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, free } : null;
}, { passive: true });
$('#now').addEventListener('touchend', e => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  if (dy > 70 && dy > Math.abs(dx)) actions['close-now']();
  else if (touch.free && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) dx < 0 ? next() : prev();
  touch = null;
}, { passive: true });

/* ---------- Tambah & hapus lagu ---------- */

let toastTimer;
function toast(msg, stay) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  if (!stay) toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

async function importFiles(list) {
  if (importing) return toast('Tunggu, masih menambahkan lagu');
  const files = [...list];
  const tracks = files.filter(f => isAudio(f) && !isLrc(f));
  const lrcs = files.filter(isLrc);
  if (!tracks.length && !lrcs.length) return files.length && toast('Tidak ada file musik di situ');
  importing = true;
  let added = 0, dupes = 0, failed = 0, lyrics = 0, full = false;
  try {
    navigator.storage?.persist?.();     // minta browser tidak menghapus lagu saat memori penuh
    for (const [i, f] of tracks.entries()) {
      if (songs.has(songId(f))) { dupes++; continue; }
      toast(`Menambahkan ${i + 1} dari ${tracks.length}`, true);
      try {
        const s = await readSong(f);
        await db.addSong(s, f);
        songs.set(s.id, s);
        added++;
      } catch (err) {
        console.error(f.name, err);
        if (err?.name === 'QuotaExceededError') { full = true; break; }
        failed++;
      }
    }
    for (const f of lrcs) {
      const text = parseLrc(await f.text());
      for (const s of songs.values()) if (s.base === baseName(f.name)) {
        s.lyrics = text;
        await db.put('songs', s);
        lyrics++;
      }
    }
  } catch (err) {
    console.error(err);
    failed++;
  } finally {
    importing = false;
  }
  render();
  renderPlayer();
  const parts = [`${added} lagu ditambahkan`];
  if (lrcs.length) parts.push(`${lyrics} lirik terpasang`);
  if (dupes) parts.push(`${dupes} sudah ada`);
  if (failed) parts.push(`${failed} gagal`);
  if (full) parts.push('penyimpanan penuh');
  toast(parts.join(', '));
}
for (const sel of ['#pick-files', '#pick-folder']) $(sel).addEventListener('change', async e => {
  await importFiles(e.target.files);
  e.target.value = '';
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); importFiles(e.dataTransfer.files); });

async function deleteSong(id) {
  await db.removeSong(id);
  for (let i; (i = p.queue.indexOf(id)) >= 0;) unqueue(i);
  p.order = p.order.filter(x => x !== id);
  if (ready?.id === id) ready = null;
  for (const pl of playlists.values()) if (pl.songs.includes(id)) {
    pl.songs = pl.songs.filter(x => x !== id);
    await db.put('playlists', pl);
  }
  songs.delete(id);
  save();
  render();
  toast('Lagu dihapus dari aplikasi');
}

/* ---------- Dialog ---------- */

const sheet = $('#sheet');
let sheetSong = null;
function openSheet(html) {
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
const opt = (act, label, extra = '') => `<button class="opt" data-act="${act}" ${extra}>${label}</button>`;
const openId = () => route.startsWith('#playlist/') ? decodeURIComponent(route.slice(10)) : null;

function songMenu(id) {
  sheetSong = id;
  const s = songs.get(id);
  openSheet(`<h2>${esc(s.title)}</h2>`
    + opt('m-next', 'Putar setelah ini') + opt('m-queue', 'Tambah ke antrean')
    + opt('m-fav', s.fav ? 'Hapus dari favorit' : 'Jadikan favorit')
    + opt('m-playlist', 'Tambah ke playlist')
    + (playlists.has(openId()) ? opt('m-unlist', 'Keluarkan dari playlist ini') : '')
    + opt('m-delete', 'Hapus dari aplikasi'));
}
function nameForm(act, title, value, button) {
  openSheet(`<form method="dialog" data-form="${act}"><h2>${title}</h2>
    <input type="text" name="name" aria-label="Nama playlist" placeholder="Nama playlist" value="${esc(value)}" required maxlength="80" autocomplete="off">
    <button class="pill main" style="padding:0 20px">${button}</button></form>`);
  sheet.querySelector('input').focus();
}
sheet.addEventListener('submit', async e => {
  const name = new FormData(e.target).get('name').trim();
  if (!name) return e.preventDefault();
  const pl = e.target.dataset.form === 'rename' ? playlists.get(openId())
    : { id: `p${Date.now()}`, songs: sheetSong ? [sheetSong] : [] };
  pl.name = name;
  playlists.set(pl.id, pl);
  await db.put('playlists', pl);
  render();
});

async function setFav(s) {
  s.fav = !s.fav;
  await db.put('songs', s);
  renderPlayer();
  if (route === '#playlist/fav') render();
}

/* ---------- Semua tombol ---------- */

const actions = {
  add: () => openSheet('<h2>Tambah lagu</h2>' + opt('pick-files', 'Pilih file lagu')
    + ('webkitdirectory' in HTMLInputElement.prototype ? opt('pick-folder', 'Pilih satu folder') : '')
    + '<p style="margin-top:12px">MP3, M4A, FLAC, OGG, Opus, WAV. File lirik .lrc dengan nama yang sama ikut terpasang.</p>'),
  'pick-files': () => { sheet.close(); $('#pick-files').click(); },
  'pick-folder': () => { sheet.close(); $('#pick-folder').click(); },
  play: d => playList(d.shelf ? shelves[d.shelf] : ctx, Number(d.i)),
  'play-shuffled': () => { p.shuffle = true; playList(ctx, Math.floor(Math.random() * ctx.length)); },
  jump: d => load(Number(d.i)),
  unqueue: d => unqueue(Number(d.i)),
  toggle, prev, next: () => next(), shuffle: toggleShuffle,
  repeat: () => { p.repeat = { off: 'all', all: 'one', one: 'off' }[p.repeat]; queueChanged(); },
  'seek-to': d => { audio.currentTime = Number(d.t); renderTime(); },
  pane: d => { pane = pane === d.pane ? 'cover' : d.pane; renderPane(); if (pane === 'queue') $('#pane .current')?.scrollIntoView({ block: 'center' }); },
  'close-now': () => { location.hash = route; },
  'fav-now': () => setFav(current()),
  menu: d => songMenu(d.id),
  'menu-now': () => songMenu(current().id),
  'm-next': () => { sheet.close(); enqueue(sheetSong, true); },
  'm-queue': () => { sheet.close(); enqueue(sheetSong, false); },
  'm-fav': () => { sheet.close(); setFav(songs.get(sheetSong)); },
  'm-playlist': () => openSheet('<h2>Tambah ke playlist</h2>' + opt('m-new', 'Buat playlist baru')
    + [...playlists.values()].map(x => opt('m-into', esc(x.name), `data-id="${esc(x.id)}"`)).join('')),
  'm-new': () => nameForm('create', 'Playlist baru', '', 'Buat'),
  'm-into': async d => {
    sheet.close();
    const pl = playlists.get(d.id);
    if (pl.songs.includes(sheetSong)) return toast(`Sudah ada di ${pl.name}`);
    pl.songs.push(sheetSong);
    await db.put('playlists', pl);
    toast(`Masuk ke ${pl.name}`);
    render();
  },
  'm-unlist': async () => {
    sheet.close();
    const pl = playlists.get(openId());
    pl.songs = pl.songs.filter(x => x !== sheetSong);
    await db.put('playlists', pl);
    render();
  },
  'm-delete': () => openSheet(`<h2>Hapus “${esc(songs.get(sheetSong).title)}”?</h2>
    <p>Lagu hilang dari aplikasi dan semua playlist. File asli di perangkatmu tidak ikut terhapus.</p>`
    + opt('m-delete-yes', 'Hapus lagu') + opt('close-sheet', 'Batal')),
  'm-delete-yes': () => { sheet.close(); deleteSong(sheetSong); },
  'close-sheet': () => sheet.close(),
  'new-playlist': () => { sheetSong = null; nameForm('create', 'Playlist baru', '', 'Buat'); },
  'edit-playlist': () => openSheet(`<h2>${esc(playlists.get(openId()).name)}</h2>`
    + opt('rename-playlist', 'Ganti nama') + opt('delete-playlist', 'Hapus playlist')),
  'rename-playlist': () => nameForm('rename', 'Ganti nama', playlists.get(openId()).name, 'Simpan'),
  'delete-playlist': () => openSheet(`<h2>Hapus playlist “${esc(playlists.get(openId()).name)}”?</h2><p>Lagu-lagunya tetap ada.</p>`
    + opt('delete-playlist-yes', 'Hapus playlist') + opt('close-sheet', 'Batal')),
  'delete-playlist-yes': async () => {
    sheet.close();
    const id = openId();
    await db.del('playlists', id);
    playlists.delete(id);
    location.replace('#playlists');
  },
  sleep: () => openSheet('<h2>Timer tidur</h2>'
    + [15, 30, 60].map(m => opt('sleep-set', `${m} menit`, `data-m="${m}"`)).join('')
    + opt('sleep-set', 'Setelah lagu ini', 'data-m="end"') + (sleepAt ? opt('sleep-set', 'Matikan timer', 'data-m="0"') : '')),
  'sleep-set': d => {
    sheet.close();
    sleepAt = d.m === 'end' ? 'end' : d.m === '0' ? 0 : Date.now() + d.m * 60000;
    $('#sleep').classList.toggle('on', !!sleepAt);
    toast(d.m === 'end' ? 'Berhenti setelah lagu ini' : sleepAt ? `Berhenti dalam ${d.m} menit` : 'Timer dimatikan');
  },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) actions[b.dataset.act](b.dataset);
});
document.addEventListener('keydown', e => {
  if (e.target.matches('input') || sheet.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space' && !e.target.closest('button, a')) { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight') audio.currentTime += 10;
  else if (e.key === 'ArrowLeft') audio.currentTime -= 10;
  else if (e.key === 'Escape' && !$('#now').hidden) actions['close-now']();
});
$('#search').addEventListener('input', render);

// Alamat #... = halaman. #now membuka pemutar, jadi tombol kembali HP menutupnya.
function navigate() {
  const open = location.hash === '#now' && !!current();
  $('#now').hidden = !open;
  $('#main').inert = $('#nav').inert = $('#mini').inert = open;
  if (open) return renderPlayer();
  const to = !location.hash || location.hash === '#now' ? '#home' : location.hash;
  if (to === route && $('#view').hasChildNodes()) return;
  route = to;
  $('#search').value = '';
  render();
  scrollTo(0, 0);
}
addEventListener('hashchange', navigate);

/* ---------- Mulai ---------- */

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
try {
  for (const s of await db.all('songs')) songs.set(s.id, s);
  for (const pl of await db.all('playlists')) playlists.set(pl.id, pl);
  const now = p.queue[p.pos];
  p.queue = p.queue.filter(id => songs.has(id));
  p.order = p.order.filter(id => songs.has(id));
  p.pos = p.queue[p.pos] === now ? p.pos : p.queue.indexOf(now);
  navigate();
  if (current()) load(p.pos, { play: false, at: saved.t || 0 });
} catch (err) {
  console.error(err);
  $('#view').innerHTML = '<p class="note">Penyimpanan browser tidak bisa dibuka. Mode penyamaran biasanya penyebabnya; coba buka di jendela biasa.</p>';
}
