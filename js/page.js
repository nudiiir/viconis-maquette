/* La page après le film : produits, 60 jours, vidéos, formulaire. */
(() => {
  const $ = id => document.getElementById(id), clamp = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

  /* ---- Les 60 jours : cinq mèches de douze points ---- */
  const DAYS = [
    [1, 'Elle commence', 'Elle reçoit son carnet de suivi. Un conseiller VICONIS répond à ses questions.'],
    [15, 'Premier point', 'Un message du conseiller, pour vérifier que la routine lui convient.'],
    [30, 'La moitié du chemin', 'Le carnet montre les jours faits et ceux qui restent.'],
    [45, 'L’habitude est prise', 'Shampooing pour nettoyer, masque pour nourrir, toner chaque jour.'],
    [60, 'Le bilan', 'Elle fait le point avec son conseiller. Et elle revient chez vous.'],
  ];
  const points = [];
  for (let k = 0; k < 12; k++) for (let s = 0; s < 5; s++) {
    const t = k / 11, o = s - 2;
    points.push([180 + o * (9 + t * 50) + Math.sin(t * 4.2 + s * .9) * (6 + t * 15), 388 - t * (368 - Math.abs(o) * 22), 2.6 + ((k * 7 + s * 5) % 5) * .75]);
  }
  $('net').innerHTML = points.map(([x, y], i) => {
    const to = [];
    if (i > 4) to.push(i - 5);
    if (i % 5 && (i * 3 % 7) < 4 && i > 5) to.push(i - 6);
    return to.map(j => `<line data-i="${i}" x1="${x}" y1="${y}" x2="${points[j][0]}" y2="${points[j][1]}"/>`).join('');
  }).join('') + points.map(([x, y, r], i) => `<circle data-i="${i}" cx="${x}" cy="${y}" r="${r}"/>`).join('');
  const dots = [...$('net').children], program = $('jours');
  let today = 0;
  function showDay(n) {
    if (n === today) return;
    today = n;
    const [, title, text] = DAYS.findLast(d => d[0] <= n);
    $('day').textContent = 'Jour ' + n; $('jt').textContent = title; $('jp').textContent = text;
    for (const e of dots) e.classList.toggle('on', +e.dataset.i < n);
  }

  const products = [...document.querySelectorAll('.soin')], cta = $('cta'), form = $('form'), film = $('film');
  function onScroll() {
    const r = program.getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0) showDay(1 + Math.round(59 * clamp(-r.top / (r.height - innerHeight) / .92)));
    if (!calm) for (const p of products) {
      const t = p.getBoundingClientRect().top / innerHeight;
      if (t < 1.1 && t > -1) p.querySelector('img').style.transform = `translateY(${clamp(t) * 90}px) scale(${1 - clamp(t) * .12})`;
    }
    /* le bouton reste à portée de main entre le film et le formulaire */
    cta.classList.toggle('on', film.getBoundingClientRect().bottom < innerHeight * .5 && form.getBoundingClientRect().top > innerHeight * .8);
  }
  showDay(1);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  cta.addEventListener('click', e => {
    e.preventDefault();
    form.scrollIntoView({ behavior: 'instant' });
    $('ph').focus({ preventScroll: true });
  });

  /* ---- Vidéos : chargées au toucher, une seule à la fois ---- */
  for (const b of document.querySelectorAll('.play')) b.addEventListener('click', () => {
    const box = b.parentElement, v = document.createElement('video');
    const close = () => { box.classList.remove('on'); v.remove(); };
    v.controls = v.playsInline = true;
    v.src = b.dataset.v;
    v.addEventListener('play', () => document.querySelectorAll('.row video').forEach(o => o !== v && o.pause()));
    v.addEventListener('error', close);
    v.addEventListener('ended', close);
    box.append(v); box.classList.add('on');
    v.play().catch(() => {}); v.focus();
  });

  /* ---- Formulaire (maquette : rien n'est envoyé) ---- */
  const WILAYAS = ['Adrar', 'Chlef', 'Laghouat', 'Oum El Bouaghi', 'Batna', 'Béjaïa', 'Biskra', 'Béchar', 'Blida', 'Bouïra', 'Tamanrasset', 'Tébessa', 'Tlemcen', 'Tiaret', 'Tizi Ouzou', 'Alger', 'Djelfa', 'Jijel', 'Sétif', 'Saïda', 'Skikda', 'Sidi Bel Abbès', 'Annaba', 'Guelma', 'Constantine', 'Médéa', 'Mostaganem', 'M’Sila', 'Mascara', 'Ouargla', 'Oran', 'El Bayadh', 'Illizi', 'Bordj Bou Arréridj', 'Boumerdès', 'El Tarf', 'Tindouf', 'Tissemsilt', 'El Oued', 'Khenchela', 'Souk Ahras', 'Tipaza', 'Mila', 'Aïn Defla', 'Naâma', 'Aïn Témouchent', 'Ghardaïa', 'Relizane', 'El M’Ghair', 'El Menia', 'Ouled Djellal', 'Bordj Badji Mokhtar', 'Béni Abbès', 'Timimoun', 'Touggourt', 'Djanet', 'In Salah', 'In Guezzam', 'Aflou', 'El Abiodh Sidi Cheikh', 'El Aricha', 'El Kantara', 'Barika', 'Bou Saâda', 'Bir El Ater', 'Ksar El Boukhari', 'Ksar Chellala', 'Aïn Oussera', 'Messaad'];
  $('wi').insertAdjacentHTML('beforeend', WILAYAS.map((w, i) => `<option>${String(i + 1).padStart(2, '0')} ${w}</option>`).join(''));

  const isPhone = v => /^0[567]\d{8}$/.test(v.replace(/[\s.\-()]/g, '').replace(/^(\+|00)213/, '0'));
  const RULES = {
    ph: [v => v.trim(), 'Écrivez le nom de votre pharmacie.'],
    wi: [v => v, 'Choisissez votre wilaya.'],
    tel: [isPhone, 'Entrez un numéro à 10 chiffres qui commence par 05, 06 ou 07.'],
  };
  const check = id => {
    const ok = !!RULES[id][0]($(id).value);
    $('e-' + id).textContent = ok ? '' : RULES[id][1];
    $(id).setAttribute('aria-invalid', !ok);
    return ok;
  };
  for (const id in RULES) $(id).addEventListener('input', () => { if ($('e-' + id).textContent) check(id); });
  $('pf').addEventListener('submit', e => {
    e.preventDefault();
    const bad = Object.keys(RULES).filter(id => !check(id));
    if (bad.length) return $(bad[0]).focus();
    $('pf').reset(); $('pf').hidden = true; $('ok').hidden = false;
  });
})();
