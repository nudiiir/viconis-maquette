/* Le film : le doigt (ou la molette) déroule une bande, les textes s'écrivent dessus. */
(() => {
  const $ = id => document.getElementById(id);
  const clamp = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const seg = (p, a, b) => { p = clamp((p - a) / (b - a)); return p * p * (3 - 2 * p); };
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const root = document.documentElement, film = $('film'), stage = $('stage');
  const cv = $('cv'), cx = cv.getContext('2d'), back = $('back'), bx = back.getContext('2d');

  /* ---- Réglages ---- */
  const FPS = FilmDecoder.FPS, COUNT = 2871;
  const LIFT = 1.9;          // sur téléphone, le romarin est remonté pour laisser la place au texte
  const MIN_PACE = 2.1;      // vitesse minimale autour d'un texte (secondes de film par écran déroulé)
  const MAX_PACE = 3.8;      // jamais plus vite que 3,8 fois le film

  /* Les arrêts, en secondes du film : l'arbre, puis un arrêt par texte. Le titre va de l'arbre à la branche. */
  const STOPS = [0, 3.1667, 4.1, 5, 7.4, 9.5, 15, 21.5, 25.5, 30, 37, 41.4, 45.6, 54.4, 58.25], LAST = STOPS.length - 1;
  const HOME = 1;            // la page s'ouvre ici, sur la branche ; en remontant, on découvre l'arbre
  /* Chaque texte est visible entre ces deux secondes */
  const VISIBLE = [[-1, 3.4], [3.68, 4.25], [4.52, 5.3], [5.95, 7.75], [8.3, 9.8], [13.9, 15.8], [19.3, 22], [24.5, 26], [27.6, 30.5], [35.6, 38.1], [40.1, 41.9], [43.9, 46.1], [51.4, 54.8], [57.2, 99]];
  /* Changements de scène : au lieu de glisser hors du cadre, coupé en deux, le personnage s'efface et le suivant apparaît.
     [début, fin de l'effacement, début, fin de l'apparition], en secondes du film */
  const FADES = [[32.25, 32.95, 33.35, 34.25], [39.1, 39.9, 42.1, 43]];
  /* Part de l'animation qui sert à l'entrée, et début de la sortie */
  const ENTER = [.5, .22, .28, .38, .16, .34, .13, .13, .13, .13, .49, .25, .26, .5];
  const LEAVE = VISIBLE.map((_, i) => i === 4 ? .8 : i === 0 ? .55 : .9);
  /* Les trois ingrédients : position dans l'image, couleur, rayon */
  const INGREDIENTS = [[.28, .655, '#2b6a2c', 13], [.543, .652, '#5a5a22', 22], [.668, .628, '#1746a8', 20]];
  /* Images fixes montrées pendant le chargement (numéro dans le film) */
  const STILLS = [0, 102, 152, 194, 240, 310, 424, 470, 516, 562, 630, 752, 798, 844, 896, 1044, 1128, 1174, 1234, 1292, 1454, 1572, 1640, 1686, 1732, 1780, 1826, 1884, 1930, 2036, 2082, 2172, 2258, 2304, 2350, 2396, 2444, 2508, 2658, 2710, 2756, 2832, 2870];

  const lite = (navigator.deviceMemory || 8) < 6 || !!navigator.connection?.saveData;
  const movie = new FilmDecoder({ url: lite ? 'media/film-leger.mp4' : 'media/film.mp4', count: COUNT, lite, onReady: () => want() });
  const stills = [];

  /* ---- Mise en page ---- */
  let W, H, wide, g;
  function size() {
    W = stage.clientWidth; H = stage.clientHeight; wide = W / H > .82;
    root.classList.toggle('wide', wide);
    stage.style.setProperty('--u', (wide ? Math.min(H / 760, W / 1000) * 1.35 : Math.min(W / 390, H / 760)) + 'px');
    const s = wide ? H / 16 : Math.max(W / 9, H / 16), w = s * 9, h = s * 16;
    g = { x: wide ? W * .73 - w / 2 : (W - w) / 2, y: (H - h) / 2, w, h };
    const q = Math.min(devicePixelRatio || 1, Math.max(1, 1536 / h * 1.1));
    cv.width = Math.round((wide ? w : W) * q); cv.height = Math.round(H * q); cv.q = q;
    const mask = 'linear-gradient(90deg,#0000,#000 16%,#000 84%,#0000)';
    cv.style.cssText = wide
      ? `left:${g.x}px;top:0;width:${w}px;height:${H}px;-webkit-mask:${mask};mask:${mask}`
      : `left:0;top:0;width:${W}px;height:${H}px`;
    cx.imageSmoothingQuality = 'high';
    buildTape(); drawLinks(); edge = 0; drawn = ''; backed = null; want();
  }

  /* ---- La bande : pixels déroulés -> secondes du film ----
     Autour de chaque texte elle avance un peu moins vite, sans jamais se figer. */
  let mark = [], len = [], linear = [], span = [];
  let s = 0, soft = 0, st = 0;           // position voulue, position intermédiaire, position affichée
  function buildTape() {
    const keep = mark.length ? place() : 0, base = matchMedia('(pointer:coarse)').matches ? H * .8 : 360;
    mark = [0]; len = []; linear = [];
    for (let i = 0; i < LAST; i++) {
      const d = STOPS[i + 1] - STOPS[i], L = base * (.72 + .07 * d);
      len.push(L); linear.push(Math.min(.9, MIN_PACE / base * L / d)); mark.push(mark[i] + L);
    }
    span = VISIBLE.map(([a, b], i) => {
      const L0 = len[i], L1 = len[Math.min(LAST - 1, i + 1)], p = mark[i + 1];
      const x = i ? toTape(a) : -1e6, y = i < VISIBLE.length - 1 ? toTape(b) : 1e9;
      return [x, Math.min(Math.max(x + L0 * .16, p - L0 * .28), p - L0 * .06), y, y + L1 * .2];
    });
    const i = Math.min(LAST - 1, Math.floor(keep));
    s = soft = st = mark[i] + (keep - i) * len[i];
  }
  function toFilm(x) {
    if (x <= 0) return 0;
    if (x >= mark[LAST]) return STOPS[LAST];
    const i = section(x), v = (x - mark[i]) / len[i];
    return STOPS[i] + (STOPS[i + 1] - STOPS[i]) * ((1 - linear[i]) * v * v * (3 - 2 * v) + linear[i] * v);
  }
  function toTape(t) {
    let a = 0, b = mark[LAST];
    for (let i = 0; i < 34; i++) { const m = (a + b) / 2; toFilm(m) < t ? a = m : b = m; }
    return (a + b) / 2;
  }
  const section = x => { let i = 0; while (i < LAST - 1 && x > mark[i + 1]) i++; return i; };
  const place = () => { const i = section(s); return i + (s - mark[i]) / len[i]; };

  /* ---- Textes ---- */
  document.querySelectorAll('[data-split]').forEach(h => {
    const cut = n => [...n.childNodes].forEach(c => {
      if (c.nodeType === 1) return cut(c);
      if (c.nodeType !== 3) return;
      const f = document.createDocumentFragment();
      c.textContent.replace(/ ([?!»])/g, '\u00a0$1').replace(/« /, '«\u00a0').split(/( )/).forEach(w => {
        if (!w) return;
        if (w === ' ') return f.append(' ');
        const o = document.createElement('span'); o.textContent = w; o.className = 'k'; f.append(o);
      });
      c.replaceWith(f);
    });
    h.setAttribute('aria-label', h.textContent.trim());
    cut(h);
  });

  const caps = VISIBLE.map((_, i) => $('c' + (i + 1))), parts = caps.map(c => [...c.querySelectorAll('.m')]);
  const lines = [...caps[1].querySelectorAll('.ln>span')], words = [...caps[2].querySelectorAll('.k')];
  const pieces = [...caps[4].querySelectorAll('.k')], free = [...caps[5].querySelectorAll('p span')], btn = caps[13].querySelector('.btn');
  const put = (e, o, y = 0, x = 0, z = 1, r = 0) => { e.style.opacity = o; e.style.transform = calm ? 'none' : `translate3d(${x}px,${y}px,0) scale(${z}) rotate(${r}deg)`; };
  const inOut = (e, p, a = 0, b = .12, c = .91, d = 1, y = 26) => put(e, seg(p, a, b) * (1 - seg(p, c, d)), y * (1 - seg(p, a, b)) - y * .8 * seg(p, c, d));

  /* une animation par texte ; p va de 0 (absent) à 1 (parti) */
  const play = [
    p => { const q = seg(p, .55, 1); put(parts[0][0], 1 - q, -70 * q); put(parts[0][1], 1 - q, 60 * q); },
    p => lines.forEach((e, i) => { const a = seg(p, i * .05, .09 + i * .05), z = seg(p, .92, 1); e.style.transform = `translateY(${calm ? 0 : (1 - a) * 112 - z * 112}%)`; e.style.opacity = calm ? a * (1 - z) : 1; }),
    p => { const z = 1 - seg(p, .94, 1); words.forEach((e, i) => { const a = seg(p, .01 + i * .018, .05 + i * .018); put(e, a * z, (1 - a) * 8); }); },
    p => {
      inOut(parts[3][0], p, 0, .07, .94, 1, 14);
      const z = 1 - seg(p, .94, 1);
      links.forEach((k, i) => {
        const s = .05 + i * .1, a = seg(p, s, s + .05), l = seg(p, s + .02, s + .08), w = seg(p, s + .05, s + .11);
        k.ring.style.opacity = a * z; k.ring.setAttribute('r', k.r * (1 + (1 - a) * 1.4));
        k.path.style.strokeDashoffset = k.length * (1 - l); k.path.style.opacity = wide ? l * z * .8 : 0;
        put(parts[3][i + 1], w * z, (1 - w) * 26);
      });
    },
    p => { const n = pieces.length; pieces.forEach((e, i) => { const a = seg(p, i / n * .1, .05 + i / n * .1), h = (i * 37 % 17) / 17, z = seg(p, .8 + h * .06, .92 + h * .08); put(e, a * (1 - z), (1 - a) * 18 + z * z * (130 + h * 120), z * (h - .45) * 150, 1 - z * .3, z * (h - .5) * 120); }); },
    p => { inOut(parts[5][0], p); const z = 1 - seg(p, .92, 1); free.forEach((e, i) => { const a = seg(p, .1 + i * .07, .18 + i * .07); put(e, a * z, (1 - a) * 16); }); },
    p => inOut(parts[6][0], p),
    p => { const a = seg(p, 0, .12), z = seg(p, .88, 1); put(parts[7][0], a * (1 - z), -H * .035 * (1 - Math.min(1, p / .6) ** 2) + z * 30); },
    p => inOut(parts[8][0], p, 0, .12, .91, 1, 10),
    p => inOut(parts[9][0], p, 0, .12, .91, 1, 10),
    p => { $('n60').textContent = Math.round(1 + 59 * clamp((p - .03) / .45)); parts[10].forEach((e, i) => inOut(e, p, i ? .1 + i * .07 : 0, i ? .18 + i * .07 : .08, .93, 1, 18)); },
    p => parts[11].forEach((e, i) => inOut(e, p, i * .13, .1 + i * .13, .94, 1)),
    p => parts[12].forEach((e, i) => inOut(e, p, i * .13, .11 + i * .13, .92, 1)),
    p => { p = clamp(p * 2); parts[13].forEach((e, i) => inOut(e, p, i * .2, .2 + i * .2, 8, 9)); btn.classList.toggle('live', p > .5); btn.tabIndex = p > .5 ? 0 : -1; },
  ];

  /* Chaque mot est relié à son ingrédient */
  let links = [];
  function drawLinks() {
    const svg = $('links'), box = stage.getBoundingClientRect();
    svg.innerHTML = '';
    const make = (n, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', n); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); return e; };
    links = INGREDIENTS.map(([x, y, stroke, size], i) => {
      const X = g.x + x * g.w, Y = g.y * (wide ? 1 : LIFT) + y * g.h, r = size * g.w / 430, word = parts[3][i + 1];
      const range = document.createRange(); range.selectNodeContents(word);
      const t = range.getBoundingClientRect(), left = t.left - box.left, right = t.right - box.left;
      const top = t.top - box.top - new DOMMatrix(getComputedStyle(word).transform).f;
      const tx = wide ? right + 14 : i === 1 ? left + t.width * .52 : Math.min(Math.max(X, left + t.width * (i === 2 ? .62 : .3)), right - 10);
      const ty = top + t.height * (wide ? .55 : .12), my = Y + r + (ty - Y - r) * .5;
      const path = make('path', { stroke, d: wide ? `M${X - r} ${Y}C${X - r - 90} ${Y} ${tx + 120} ${ty} ${tx} ${ty}` : `M${X} ${Y + r}C${X} ${my} ${tx} ${my} ${tx} ${ty}` });
      const length = path.getTotalLength(); path.style.strokeDasharray = length;
      return { path, length, r, ring: make('circle', { cx: X, cy: Y, r, stroke }) };
    });
  }

  /* ---- Mouvements ---- */
  let anim = null, drag = null, touching = false, gliding = 0;
  const top0 = () => film.offsetTop, inFilm = () => scrollY <= top0() + 2, below = () => top0() + film.offsetHeight;
  const glide = y => { gliding = performance.now() + 800; scrollTo({ top: y, behavior: calm ? 'instant' : 'smooth' }); };
  const settleTo = (to, tau) => { anim = { to, from: s, t0: performance.now(), tau }; want(); };
  function playTo(i) {
    i = Math.max(0, Math.min(LAST, i));
    anim = { to: mark[i], from: s, t0: performance.now(), ms: calm ? 1 : Math.max(1100, Math.min(2600, Math.abs(STOPS[i] - t) * 520)) };
    want();
  }
  /* fin de geste : l'élan continue et se pose sur le premier texte rencontré */
  function release(v) {
    const i = section(s), L = len[i], way = Math.sign(v), far = s + v * 340;
    // entre l'arbre et la branche, on ne s'arrête jamais en chemin
    if (i < HOME) return settleTo(mark[s - mark[i] < L * .14 ? i : mark[i + 1] - s < L * .14 ? i + 1 : (way || movie.dir) < 0 ? i : i + 1], 330);
    if (Math.abs(v) > .06) {
      const next = way > 0 ? mark.find(p => p > s + L * .07) ?? mark[LAST] : mark.findLast(p => p < s - L * .07) ?? 0;
      const to = (far - next) * way > -L * .2 ? next : far;
      return settleTo(to, Math.max(130, Math.min(430, Math.abs(to - s) / Math.abs(v))));
    }
    for (const p of [mark[i], mark[i + 1]]) if (Math.abs(s - p) < L * .14) return settleTo(p, 200);
  }

  /* doigt */
  let sx = 0, sy = 0, mine = false;
  addEventListener('touchstart', e => {
    const p = e.touches[0]; touching = true;
    mine = (inFilm() || stage.contains(e.target)) && e.touches.length === 1;
    sx = p.clientX; sy = p.clientY; drag = null;
    if (mine) { anim = null; s = soft = st; }
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (!mine || e.touches.length > 1) return;
    if (e.cancelable) e.preventDefault();
    const p = e.touches[0], y = p.clientY, n = performance.now();
    if (!drag) {
      const d = sy - y;
      if (Math.abs(d) >= 4 && Math.abs(d) >= Math.abs(sx - p.clientX)) drag = { y, s0: s + Math.max(0, scrollY - top0()), end: s > mark[LAST] - 40, v: 0, ly: y, lt: n };
      return;
    }
    const dt = Math.max(1, n - drag.lt);
    drag.v += ((drag.ly - y) / dt - drag.v) * Math.min(1, dt / 35); drag.ly = y; drag.lt = n;
    const x = drag.s0 + drag.y - y, over = drag.end ? Math.max(0, x - mark[LAST]) : 0;
    s = Math.max(0, Math.min(mark[LAST], x));
    if (Math.abs(scrollY - top0() - over) > .5) { gliding = n + 100; scrollTo(0, top0() + over); }
    want();
  }, { passive: false });
  const lift = e => {
    touching = e.touches.length > 0;
    if (!drag) return;
    const v = performance.now() - drag.lt > 80 ? 0 : Math.max(-4, Math.min(4, drag.v)), over = scrollY - top0();
    drag = null;
    if (over > 2) return glide(v > .2 || v > -.2 && over > H * .16 ? below() : top0());
    release(v); want();
  };
  for (const x of ['touchend', 'touchcancel']) addEventListener(x, lift, { passive: true });

  /* molette et pavé tactile */
  let lastWheel = 0, sum = 0, idleWheel = 0;
  addEventListener('wheel', e => {
    if (e.ctrlKey || !e.deltaY || !inFilm()) return;
    const n = performance.now(), dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    e.preventDefault();
    if (dy > 0 && s >= mark[LAST] - 1 && mark[LAST] - st < 30) { if (n > gliding) glide(below()); return; }
    if (n - lastWheel > 160) sum = 0;
    lastWheel = n; sum += dy;
    if (Math.abs(dy) < 90 && Math.abs(sum) > len[section(s)] * 1.4) return; // l'élan d'un pavé tactile ne traverse pas plusieurs textes
    if (anim) { anim = null; s = st; }
    s = Math.max(0, Math.min(mark[LAST], st + Math.max(-len[0], Math.min(len[0], s - st + Math.max(-140, Math.min(140, dy))))));
    want();
    clearTimeout(idleWheel);
    idleWheel = setTimeout(() => { if (!anim && !drag) release(0); }, 220);
  }, { passive: false });

  /* clavier */
  addEventListener('keydown', e => {
    if (!inFilm() || e.target.closest?.('input,select,textarea,video,button,a') && (e.key === ' ' || e.key === 'Enter')) return;
    const way = { ArrowDown: 1, PageDown: 1, ' ': e.shiftKey ? -1 : 1, ArrowUp: -1, PageUp: -1 }[e.key];
    if (!way) return;
    e.preventDefault();
    if (e.repeat) return;
    if (way > 0 && s >= mark[LAST] - 1) return glide(below());
    let i = section(s + 1);
    if (way > 0) i++; else if (s - mark[i] < len[i] * .07) i--;
    playTo(i);
  });

  /* entre le film et la suite, on termine le mouvement commencé */
  let lastY = 0, goingDown = true, idle = 0;
  const lock = () => root.classList.toggle('lock', inFilm());
  function settle() {
    if (touching || performance.now() < gliding) { idle = setTimeout(settle, 150); return; }
    const o = scrollY - top0();
    if (o > 2 && o < film.offsetHeight - 2) glide(goingDown ? below() : top0());
  }
  addEventListener('scroll', () => {
    lock();
    if (scrollY !== lastY && performance.now() > gliding) goingDown = scrollY > lastY;
    lastY = scrollY; clearTimeout(idle); idle = setTimeout(settle, 150);
  }, { passive: true });

  /* ---- Boucle ---- */
  const bar = $('bar'), num = bar.lastElementChild, skip = $('skip');
  const state = VISIBLE.map((_, i) => i ? -1 : 0);   // -1 absent, 0 écrit, 1 parti
  let t = 0, cur = 0, raf = 0, last = 0, still = 1, pace = .016, veil = 1, drawn = '', backed = null, pct = '';
  function want() { if (!raf) raf = requestAnimationFrame(tick); }

  function tick(now) {
    raf = 0;
    const dt = Math.min(.05, Math.max(.001, (now - last) / 1000)); last = now; pace += (dt - pace) * .06;
    if (anim) {
      const e = performance.now() - anim.t0, k = clamp(e / anim.ms);
      const a = anim.ms ? (k < .5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2) : 1 - Math.exp(-e / anim.tau);
      s = anim.from + (anim.to - anim.from) * a;
      if (anim.ms ? a >= 1 : Math.abs(anim.to - s) < .4) { s = anim.to; anim = null; }
    }
    /* doigt : la bande suit de près. Molette : deux ressorts, pour que chaque cran démarre et finisse en douceur */
    let ns;
    if (calm) ns = soft = s;
    else if (anim || drag || touching) { ns = st + (s - st) * (1 - Math.exp(-dt * (anim ? 26 : 17))); soft = ns; }
    else { const k = 1 - Math.exp(-dt * 13); soft += (s - soft) * k; ns = st + (soft - st) * k; }
    if (Math.abs(s - ns) < .05) ns = soft = s;
    let nt = toFilm(ns); const cap = MAX_PACE * dt;
    if (!calm && Math.abs(nt - t) > cap) { // un geste violent est déroulé vite, jamais d'un bond
      let a = st, b = ns;
      for (let i = 0; i < 14; i++) { const m = (a + b) / 2; Math.abs(toFilm(m) - t) < cap ? a = m : b = m; }
      ns = a; nt = toFilm(ns);
    }
    const dir = nt === t ? movie.dir : nt < t ? -1 : 1, speed = (nt - t) / dt * FPS;
    st = ns; t = nt;
    const moving = st !== s || !!anim;
    still = moving || touching && drag ? 0 : Math.min(1, still + dt / .2);
    let at = t; veil = 1;
    for (const [a, b, c, d] of FADES) if (t > a && t < d) { const out = t < (b + c) / 2; at = out ? a : d; veil = out ? 1 - seg(t, a, b) : seg(t, c, d); }
    cur = Math.min(COUNT - 1, at * FPS);
    movie.move(cur, dir, speed);
    paint(moving);

    const shown = seg(t, STOPS[HOME] + .05, STOPS[HOME] + .5);
    // téléphone : le titre s'efface pendant que l'arbre passe derrière lui
    const clear = wide ? 1 : 1 - seg(t, .1, .55) * (1 - seg(t, 2.3, 2.95));
    caps[0].style.opacity = clear; $('tag').style.opacity = clear * (1 - shown);
    bar.style.opacity = skip.style.opacity = shown; skip.style.visibility = shown ? 'visible' : 'hidden';
    const v = Math.round(clamp((t - STOPS[HOME]) / (STOPS[LAST] - STOPS[HOME])) * 100) + '\u202f%';
    if (v !== pct) num.textContent = pct = v;

    if (write(dt) || moving || still < 1) want();
  }

  function paint(moving) {
    const i = Math.floor(cur + 1e-6);
    let f = cur - i; f += (Math.round(f) - f) * seg(still, 0, 1);
    let A = movie.nearest();
    if (!A || A.gap > 32) {
      let k = -1, d = 1e9;
      stills.forEach((m, n) => { const x = Math.abs(STILLS[n] - cur); if (x < d) { d = x; k = n; } });
      if (k >= 0 && (!A || d < A.gap)) A = { index: 's' + k, image: stills[k] };
    }
    if (!A) return;
    const B = A.index === i && f > .02 && (pace < .024 || !moving) ? movie.frames.get(i + 1) : null;
    const slides = t < 2 || t > 9.9 && t < 13.6 || t > 32 && t < 51.2;
    const shown = veil < 1 && A.gap > 12 ? 0 : veil;    // l'image attendue n'est pas encore prête : le ciel seul
    const key = shown.toFixed(3) + (slides ? t.toFixed(3) : '') + A.index + '/' + (B ? f.toFixed(2) : 0);
    if (key === drawn && !movie.changed) return;
    movie.changed = false;
    const q = cv.q, x = wide ? 0 : g.x * q;
    const up = wide ? 1 : seg(t, .5, 1.9) + (LIFT - 1) * (seg(t, .5, 1.9) - seg(t, 10, 13.5)) - seg(t, 32.3, 35.4) * (1 - seg(t, 47.3, 50.9));
    const draw = (m, o) => { cx.globalAlpha = o; cx.drawImage(m, x, g.y * up * q, g.w * q, g.h * q); };
    if (shown < 1) draw(scenery[0], 1); if (shown) draw(A.image, shown); if (B && shown === 1) draw(B, f); cx.globalAlpha = 1;
    if (wide) { backdrop(); soften(); }
    if (!drawn) stage.classList.add('on');
    drawn = key;
  }

  /* Grand écran : la branche sort du cadre à gauche et à droite. Ses bords se fondent plus loin, pour ne jamais paraître coupés. */
  let edge = 16;
  function soften() {
    const e = Math.round(16 + 20 * (seg(t, .15, .8) - seg(t, 2.2, 2.8)));
    if (e === edge) return;
    edge = e;
    cv.style.webkitMaskImage = cv.style.maskImage = `linear-gradient(90deg,#0000,#0003 ${(e * .4).toFixed(1)}%,#000 ${e}%,#000 ${100 - e}%,#0003 ${(100 - e * .4).toFixed(1)}%,#0000)`;
  }

  /* Grand écran : la page prolonge l'image avec deux décors vides et flous (le ciel, puis la table), en miroir
     de chaque côté. Jamais avec les bords de l'image en cours : un bras au bord y devenait une longue traînée. */
  const scenery = ['ciel', 'table'].map(n => { const m = new Image(); m.onload = () => { backed = null; drawn = ''; want(); }; m.src = `media/${n}.webp`; return m; });
  function backdrop() {
    const ready = m => m.complete && m.naturalWidth, u = ready(scenery[1]) ? Math.round(seg(t, 47.6, 50.6) * 100) / 100 : 0;
    if (!ready(scenery[0]) || backed === u) return;
    backed = u;
    const k = 120 / H; back.width = Math.round(W * k); back.height = 120; bx.imageSmoothingQuality = 'high';
    const w = g.w * k, x0 = g.x * k, first = -Math.ceil(x0 / w), last = Math.ceil((back.width - x0) / w);
    scenery.forEach((m, n) => {
      bx.globalAlpha = n ? u : 1;
      if (bx.globalAlpha) for (let i = first; i < last; i++) {
        const flip = i & 1, x = Math.round(x0 + i * w), tw = Math.round(x0 + (i + 1) * w) - x;
        bx.setTransform(flip ? -1 : 1, 0, 0, 1, flip ? x + tw : x, 0); bx.drawImage(m, 0, 0, tw, 120);
      }
    });
    bx.setTransform(1, 0, 0, 1, 0, 0); bx.globalAlpha = 1;
  }

  /* textes : écrits et effacés par le doigt lui-même, dans les deux sens */
  function write(dt) {
    let busy = false;
    for (let n = 0; n < VISIBLE.length; n++) {
      const [a, b, c, d] = span[n], q = state[n];
      const goal = st <= a ? -1 : st < b ? (st - a) / (b - a) - 1 : st <= c ? 0 : st < d ? (st - c) / (d - c) : 1;
      const step = dt / (n === 2 || n === 3 || n === 10 ? .75 : .42);
      const x = calm ? goal : q + Math.max(-step, Math.min(step, goal - q));
      if (x === q) continue;
      state[n] = x; if (x !== goal) busy = true;
      const el = caps[n], show = x > -1 && x < 1;
      if (show !== el.classList.contains('show')) {
        el.classList.toggle('show', show);
        if (n === 3) $('links').style.display = show ? '' : 'none';
      }
      if (show) play[n](x <= 0 ? ENTER[n] * (1 + x) : LEAVE[n] + (1 - LEAVE[n]) * x);
    }
    return busy;
  }

  /* ---- Démarrage ---- */
  stage.addEventListener('click', e => { if (!e.target.closest('a,button') && s < mark[HOME] + 20) playTo(s < mark[HOME] - 20 ? HOME : HOME + 1); });
  for (const b of [btn, skip]) b.addEventListener('click', e => { e.preventDefault(); anim = null; scrollTo({ top: below(), behavior: calm || b === skip ? 'instant' : 'smooth' }); gliding = performance.now() + 800; });
  new ResizeObserver(() => { if (stage.clientWidth !== W || stage.clientHeight !== H) size(); }).observe(stage);
  size(); lock();
  s = soft = st = mark[HOME]; t = STOPS[HOME];
  if (scrollY > 2) { s = soft = st = mark[LAST]; t = STOPS[LAST]; state[0] = 1; caps[0].classList.remove('show'); }
  $('links').style.display = 'none';
  document.fonts?.ready.then(() => { drawLinks(); want(); });
  const first = [2, 1, 0];   // d'abord l'image d'ouverture, puis l'arbre au-dessus
  const loadStill = n => {
    if (n >= STILLS.length) return;
    const k = first[n] ?? n;
    const m = new Image();
    m.onload = () => { stills[k] = m; want(); loadStill(n + 1); };
    m.onerror = () => loadStill(n + 1);
    m.src = `media/f/${k}.webp`;
  };
  loadStill(0);
  movie.load();
  self.film = { movie, playTo, get time() { return t; } };
})();
