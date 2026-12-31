/* Lecture du film image par image, dans les deux sens, à la vitesse du doigt.
   - Le film : H.264, 48 images/s, un groupe fermé de 12 images. Une image sur deux est « jetable »
     (aucune autre n'en dépend) : quand on va vite, ou sur un petit téléphone, on la saute.
   - Navigateur avec WebCodecs : décodage direct. Sinon : <video>, déplacé image par image.       */
class FilmDecoder {
  static FPS = 48;
  static GOP = 12;

  constructor({ url, count, lite, onReady }) {
    this.url = url;
    this.count = count;           // nombre total d'images
    this.lite = lite;             // téléphone modeste : 24 images/s, moins de mémoire
    this.onReady = onReady;       // une nouvelle image proche est prête
    this.width = lite ? 576 : 864;
    this.height = this.width * 16 / 9;
    this.max = lite ? 28 : 46;    // images gardées en mémoire
    this.frames = new Map();      // numéro d'image -> canvas
    this.pending = new Map();     // groupe envoyé au décodeur -> heure
    this.pos = 0;                 // image demandée (décimale)
    this.dir = 1;
    this.speed = 0;               // images par seconde
    this.mode = '';
    this.fails = 0;
  }

  /* ---- Chargement ---- */
  async load() {
    this.mode = self.VideoDecoder ? 'codec' : 'video';
    this.data = new Uint8Array(1 << 20);
    this.got = 0;
    try {
      const r = await fetch(this.url);
      if (!r.ok) throw 0;
      const reader = r.body.getReader();
      for (let x; !(x = await reader.read()).done;) this.append(x.value);
      this.blob = new Blob([this.data.subarray(0, this.got)], { type: 'video/mp4' });
      if (this.mode === 'codec') {
        const s = await VideoDecoder.isConfigSupported(this.track.config).catch(() => 0);
        if (!s?.supported) this.mode = 'video';
      }
      this.mode === 'video' ? this.startVideo() : this.decode();
    } catch {
      this.mode = 'video';
      this.frames.clear();
      if (!this.video) this.startVideo(this.url);
    }
  }

  append(chunk) {
    const need = this.got + chunk.length;
    if (need > this.data.length) this.grow(Math.max(this.data.length * 2, need));
    this.data.set(chunk, this.got);
    this.got = need;
    if (!this.track && (this.track = FilmDecoder.parse(this.data.subarray(0, this.got))))
      this.grow(Math.max(this.track.end, this.got));
    if (this.track && this.mode === 'codec') this.decode();
  }

  grow(size) {
    const b = new Uint8Array(size);
    b.set(this.data.subarray(0, this.got));
    this.data = b;
  }

  /* Table des images d'un MP4 à une seule piste (index placé au début du fichier) */
  static parse(a) {
    const d = new DataView(a.buffer, a.byteOffset, a.length);
    const name = p => String.fromCharCode(a[p + 4], a[p + 5], a[p + 6], a[p + 7]);
    const find = (p, end, path) => {
      while (p + 8 <= end) {
        const z = d.getUint32(p);
        if (z < 8) return 0;
        if (name(p) === path[0]) {
          if (path.length < 2) return p;
          return p + z > end ? 0 : find(p + 8, p + z, path.slice(1));
        }
        p += z;
      }
      return 0;
    };
    const moov = find(0, a.length, ['moov']);
    if (!moov || moov + d.getUint32(moov) > a.length) return null;
    const table = n => find(0, a.length, ['moov', 'trak', 'mdia', 'minf', 'stbl', n]);

    const stsz = table('stsz'), stco = table('stco'), stsd = table('stsd'), ctts = table('ctts'), stts = table('stts');
    const n = d.getUint32(stsz + 16), offset = [];
    let o = d.getUint32(stco + 16);
    for (let i = 0; i < n; i++) { offset.push(o); o += d.getUint32(stsz + 20 + i * 4); }
    offset.push(o);

    /* ordre de décodage -> ordre d'affichage */
    const step = d.getUint32(stts + 20), shift = [];
    if (ctts) for (let k = 0, p = ctts + 16; k < d.getUint32(ctts + 12); k++, p += 8)
      for (let c = d.getUint32(p); c--;) shift.push(d.getInt32(p + 4) / step);
    else shift.length = n, shift.fill(0);
    const min = shift.reduce((x, y) => Math.min(x, y), 1e9);
    const shown = shift.map((s, i) => Math.round(i + s - min));

    const avcC = find(stsd + 16 + 86, stsd + d.getUint32(stsd), ['avcC']);
    const desc = a.slice(avcC + 8, avcC + d.getUint32(avcC)), hex = v => v.toString(16).padStart(2, '0');
    return {
      offset, shown, end: o,
      config: { codec: 'avc1.' + hex(desc[1]) + hex(desc[2]) + hex(desc[3]), description: desc, optimizeForLatency: true },
    };
  }

  /* ---- Décodage direct ---- */
  get sparse() { return this.lite || this.speed > 100; } // on se contente d'une image sur deux

  complete(group) {
    const a = group * FilmDecoder.GOP, b = Math.min(this.count, a + FilmDecoder.GOP);
    for (let i = a; i < b; i++) if (!this.frames.has(i) && !(this.sparse && i % 2 && i !== b - 1)) return false;
    return true;
  }

  /* image « jetable » : premier NAL de type 1 avec nal_ref_idc = 0 */
  disposable(sample) { const h = this.data[this.track.offset[sample] + 4]; return (h & 31) === 1 && !(h >> 5 & 3); }

  open() {
    this.pending.clear();
    this.decoder = new VideoDecoder({
      output: f => {
        const i = Math.round(f.timestamp * FilmDecoder.FPS / 1e6), G = FilmDecoder.GOP, group = Math.floor(i / G);
        if (!this.frames.has(i)) {
          const c = this.canvas();
          c.ctx.drawImage(f, 0, 0, this.width, this.height);
          this.frames.set(i, c);
        }
        f.close();
        this.fails = 0;
        if (i === Math.min(this.count, (group + 1) * G) - 1) this.pending.delete(group);
        if (Math.abs(i - this.pos) < 4) this.onReady();
        this.decode();
      },
      error: () => this.failed(),
    });
    this.decoder.configure(this.track.config);
  }

  failed() {
    this.decoder = null;
    this.pending.clear();
    if (++this.fails <= 3) return setTimeout(() => this.decode(), 50);
    this.mode = 'video';
    if (this.blob) this.startVideo();
  }

  /* réutilise l'image la plus éloignée de la lecture */
  canvas() {
    if (this.frames.size >= this.max) {
      let far = -1, key = -1;
      for (const i of this.frames.keys()) {
        const e = Math.abs(i - this.pos - this.dir * 14);
        if (e > far) { far = e; key = i; }
      }
      const c = this.frames.get(key);
      this.frames.delete(key);
      return c;
    }
    const c = document.createElement('canvas');
    c.width = this.width;
    c.height = this.height;
    c.ctx = c.getContext('2d', { alpha: false });
    return c;
  }

  decode() {
    if (!this.track || this.mode !== 'codec' || this.flushing) return;
    const G = FilmDecoder.GOP, now = Math.floor(this.pos / G), last = Math.ceil(this.count / G);
    try {
      if (this.decoder?.state !== 'configured') this.open();
      for (const k of [0, 1, 2]) {
        const g = now + k * this.dir;
        if (g < 0 || g >= last || this.pending.has(g) || this.complete(g)) continue;
        if (this.pending.size >= 2) break;
        const a = g * G, b = Math.min(this.count, a + G);
        if (this.track.offset[b] > this.got) continue;
        this.pending.set(g, performance.now());
        for (let i = a; i < b; i++) {
          if (this.sparse && this.disposable(i)) continue;
          this.decoder.decode(new EncodedVideoChunk({
            type: i === a ? 'key' : 'delta',
            timestamp: Math.round(this.track.shown[i] * 1e6 / FilmDecoder.FPS),
            data: this.data.subarray(this.track.offset[i], this.track.offset[i + 1]),
          }));
        }
      }
      if (this.pending.size) setTimeout(() => this.nudge(), 140);
    } catch { this.failed(); }
  }

  /* certains décodeurs gardent les dernières images : on les réclame */
  nudge() {
    if (this.flushing || !this.pending.size || this.decoder?.state !== 'configured') return;
    if (performance.now() - Math.max(...this.pending.values()) < 120) return;
    this.flushing = true;
    this.decoder.flush().catch(() => { this.decoder = null; }).finally(() => {
      this.flushing = false;
      this.pending.clear();
      this.onReady();
      this.decode();
    });
  }

  /* ---- Sans WebCodecs ---- */
  startVideo(url) {
    const v = this.video = document.createElement('video'), c = document.createElement('canvas');
    v.muted = v.playsInline = true;
    v.preload = 'auto';
    v.src = url || URL.createObjectURL(this.blob);
    c.width = this.width;
    c.height = this.height;
    c.ctx = c.getContext('2d');
    this.shown = -1;
    v.onloadeddata = () => v.play().then(() => v.pause()).catch(() => {}).finally(() => this.seek());
    v.onseeked = () => {
      this.seeking = false;
      if (this.shown >= 0) {
        c.ctx.drawImage(v, 0, 0, c.width, c.height);
        this.frames.clear();
        this.frames.set(this.shown, c);
        this.changed = true;
      }
      this.onReady();
    };
    v.load();
  }

  seek() {
    const v = this.video;
    if (!v || this.seeking || v.readyState < 2) return;
    const i = Math.round(this.pos);
    if (i === this.shown) return;
    this.shown = i;
    this.seeking = true;
    v.currentTime = (i + .5) / FilmDecoder.FPS;
  }

  /* ---- Utilisation ---- */
  move(pos, dir, speed) {
    this.pos = pos;
    this.dir = dir;
    this.speed = Math.abs(speed);
    if (this.mode === 'codec') this.decode(); else if (this.video) this.seek();
  }

  /* la bonne image, sinon la dernière prête du côté d'où l'on vient (jamais d'aller-retour) */
  nearest() {
    const i = Math.floor(this.pos + 1e-6);
    if (this.frames.has(i)) return { index: i, image: this.frames.get(i), gap: 0 };
    let index = -1, gap = 1e9;
    for (const k of this.frames.keys()) {
      const x = (i - k) * this.dir, e = x >= 0 ? x : 40 - x;
      if (e < gap) { gap = e; index = k; }
    }
    return index < 0 ? null : { index, image: this.frames.get(index), gap };
  }
}
