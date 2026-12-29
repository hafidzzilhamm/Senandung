// Satu pemutar untuk dua mesin: <audio> (file & streaming) dan pemutar resmi YouTube.
// app.js cukup memakai `player`, tanpa perlu tahu mesin mana yang jalan.

const EVENTS = ['play', 'pause', 'playing', 'timeupdate', 'ended', 'error', 'loadedmetadata', 'seeked'];

let api;
const loadApi = () => api ??= new Promise((resolve, reject) => {
  window.onYouTubeIframeAPIReady = () => resolve(window.YT);
  const el = document.createElement('script');
  el.src = 'https://www.youtube.com/iframe_api';
  el.onerror = () => { api = null; reject(new Error('Pemutar YouTube tidak bisa dimuat')); };
  document.head.append(el);
});

class YouTubeEngine extends EventTarget {
  yt = null; paused = true; want = null; vol = 1; timer = 0;
  emit(name) { this.dispatchEvent(new Event(name)); }

  async load(video, play, at) {
    const want = this.want = { video, play, at };
    this.paused = true;
    try {
      const YT = await loadApi();
      if (this.want !== want) return;
      if (this.ready) this.cue();
      else if (!this.yt) {
        this.yt = new YT.Player('yt-frame', {
          width: '100%', height: '100%',
          playerVars: { playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => { this.ready = true; this.volume = this.vol; if (this.want) this.cue(); },
            onStateChange: e => this.state(e.data),
            onError: () => this.want && this.emit('error'),
          },
        });
      }
    } catch (err) {
      console.warn(err);
      if (this.want === want) this.emit('error');
    }
  }
  cue() {
    const { video, play, at } = this.want;
    this.yt[play ? 'loadVideoById' : 'cueVideoById']({ videoId: video, startSeconds: at || 0 });
  }
  state(n) {
    if (!this.want) return;
    if (n === 1) {
      this.paused = false;
      this.emit('loadedmetadata'); this.emit('play'); this.emit('playing');
      clearInterval(this.timer);
      this.timer = setInterval(() => this.emit('timeupdate'), 250);
    } else if (n === 2 || n === 0) {
      clearInterval(this.timer);
      this.paused = true;
      this.emit('pause');
      if (n === 0) this.emit('ended');
    }
  }
  stop() {
    this.want = null;
    this.paused = true;
    clearInterval(this.timer);
    if (this.ready) this.yt.stopVideo();
  }
  async play() {
    if (this.want) this.want.play = true;
    if (this.ready) this.yt.playVideo();
  }
  pause() {
    if (this.want) this.want.play = false;
    if (this.ready) this.yt.pauseVideo();
  }
  get currentTime() { return this.ready && this.yt.getCurrentTime?.() || 0; }
  set currentTime(t) { if (this.ready) { this.yt.seekTo(t, true); this.emit('seeked'); } }
  get duration() { return this.ready && this.yt.getDuration?.() || NaN; }
  set volume(v) { this.vol = v; if (this.ready) this.yt.setVolume(v * 100); }
}

class Player extends EventTarget {
  constructor(audio) {
    super();
    this.audio = this.engine = audio;
    this.youtube = new YouTubeEngine();
    for (const engine of [audio, this.youtube]) for (const name of EVENTS) {
      engine.addEventListener(name, () => {
        if (engine === this.engine && !(name === 'error' && !this.loaded)) this.dispatchEvent(new Event(name));
      });
    }
  }
  get loaded() { return this.engine === this.youtube ? !!this.youtube.want : this.audio.hasAttribute('src'); }
  clear() {
    this.youtube.stop();
    this.audio.pause();
    const old = this.audio.src;
    this.audio.removeAttribute('src');
    this.audio.load();
    if (old.startsWith('blob:')) URL.revokeObjectURL(old);
    this.dispatchEvent(new Event('pause'));
  }
  // source: { video } untuk YouTube, atau { url }
  open({ video, url }, play, at) {
    if (video) {
      this.clear();
      this.engine = this.youtube;
      this.youtube.load(video, play, at);
      return;
    }
    if (this.engine === this.youtube) this.youtube.stop();
    this.engine = this.audio;
    const old = this.audio.src;
    this.audio.src = url;
    if (old.startsWith('blob:')) URL.revokeObjectURL(old);
    if (at) this.audio.currentTime = at;
    if (play) this.play();
  }
  play() {
    // Format yang tidak didukung ditangani di event 'error'.
    return this.engine.play().catch(err => ['AbortError', 'NotSupportedError'].includes(err.name) || console.warn(err));
  }
  pause() { this.engine.pause(); }
  get paused() { return this.engine.paused; }
  get duration() { return this.engine.duration; }
  get currentTime() { return this.engine.currentTime; }
  set currentTime(t) { this.engine.currentTime = t; }
  set volume(v) { this.audio.volume = v; this.youtube.volume = v; }
}
export const player = new Player(document.querySelector('#audio'));
