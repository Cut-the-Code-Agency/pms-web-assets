// Card spin: in een mineralenslider draait alleen de steen van de middelste (actieve) kaart; de kaarten ernaast tonen
// hun stilstaande foto. Klik of veeg je naar een andere kaart, dan gaat die draaien en staat de vorige stil.
// Draaien kan alleen bij een mineraal met een draaiende opname (map spin/<slug>/ in deze repo: spin.webm + spin.mp4);
// de andere blijven stilstaan. Een nieuwe opname: map toevoegen en de slug in data-slugs zetten.
//
// Laden met defer in de page-footer (Home):
//   <script src=".../card-spin.js" defer
//     data-blocks=".featured-minerals-alt_wrap"                         ← blokken met een slider waarin dit gebeurt
//     data-slugs="foundry-grade-chromite-sand guyanese-bauxite"></script> ← slugs met een opname
// Per slide: [data-slug] (Mineral Slide › Slug) en de foto in .mineral-slide_visual.
//
// Werkt per blok en per slider: twee sliders op een pagina storen elkaar niet. De video per mineraal wordt gedeeld
// met stone-travel.js (spin-video.js); landt de reizende steen in de actieve kaart, dan neemt dit script het tekenen
// over in hetzelfde beeld (release) en geeft het terug als de steen weer opstijgt (hold). Zie stone-travel.js.
// Minder beweging: niets (foto's). Zonder opname of als afspelen niet lukt: foto.

import { getSpinVideo, hasFrame } from './spin-video.js';

(() => {
  const script = document.currentScript;
  const cfg = script.dataset;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const SLUGS = new Set((cfg.slugs || 'foundry-grade-chromite-sand').split(/[\s,]+/).filter(Boolean));
  const FADE = 300; // ms, motion.md Opacity
  const EASE = 'cubic-bezier(.5,0,.5,1)';

  const layers = new Map(); // img → laag
  const slugOf = slide => (slide.matches('[data-slug]') ? slide : slide.querySelector('[data-slug]'))?.getAttribute('data-slug') || '';
  const imgOf = slide => slide.querySelector('.mineral-slide_visual img');

  // Laag: canvas exact over het beeldvlak van de foto (vierkant beeld, object-fit: contain)
  function layerFor(img, slug) {
    let l = layers.get(img);
    if (l) return l;
    const spin = getSpinVideo(slug, script.src);
    const cv = document.createElement('canvas');
    cv.className = 'card-spin_canvas';
    cv.setAttribute('aria-hidden', 'true');
    Object.assign(cv.style, { position: 'absolute', pointerEvents: 'none', opacity: '0', transition: `opacity ${FADE}ms ${EASE}` });
    const parent = img.parentElement;
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    img.after(cv);
    const ctx = cv.getContext('2d');
    l = { img, cv, ctx, spin, slug, on: false, side: 0 };
    const fit = () => {
      const s = getComputedStyle(img);
      const bw = img.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      const bh = img.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom);
      const side = Math.max(0, Math.min(bw, bh));
      l.side = side;
      Object.assign(cv.style, {
        width: side + 'px', height: side + 'px',
        left: img.offsetLeft + parseFloat(s.paddingLeft) + (bw - side) / 2 + 'px',
        top: img.offsetTop + parseFloat(s.paddingTop) + (bh - side) / 2 + 'px',
      });
      const px = Math.round(side * Math.min(devicePixelRatio || 1, 2));
      if (cv.width !== px) cv.width = cv.height = px;
      if (l.on) draw(l);
    };
    fit();
    new ResizeObserver(fit).observe(img);
    layers.set(img, l);
    return l;
  }
  function draw(l) {
    const v = l.spin.video;
    if (v.readyState < 2) return;
    l.ctx.clearRect(0, 0, l.cv.width, l.cv.height);
    l.ctx.drawImage(v, 0, 0, l.cv.width, l.cv.height);
  }
  // instant: zonder overvloei (overdracht met de reizende steen, of de lus wisselt naar de tweeling op dezelfde plek)
  function show(l, instant) {
    if (l.on) return;
    l.on = true;
    draw(l);
    setFade(l, instant);
    l.cv.style.opacity = '1';
    l.img.style.opacity = '0';
    loop();
  }
  function hide(l, instant) {
    if (!l.on) return;
    l.on = false;
    setFade(l, instant);
    l.cv.style.opacity = '0';
    if (!l.img.hasAttribute('data-stone-held')) l.img.style.opacity = '';
  }
  function setFade(l, instant) {
    const tr = instant ? 'none' : `opacity ${FADE}ms ${EASE}`;
    l.cv.style.transition = tr;
    l.img.style.transition = tr;
    if (instant) { void l.cv.offsetWidth; }
  }

  let running = false;
  function loop() {
    if (running) return;
    running = true;
    const tick = () => {
      let any = false;
      for (const l of layers.values()) {
        // ook tijdens het uitvagen doortekenen, anders bevriest de laatste stand
        if (l.on || parseFloat(getComputedStyle(l.cv).opacity) > 0) { any = true; if (hasFrame(l.spin.video) || l.on) draw(l); }
      }
      if (any && !document.hidden) requestAnimationFrame(tick); else running = false;
    };
    requestAnimationFrame(tick);
  }

  // Wie wil welke video: alleen de actieve kaart van elke slider (in beeld)
  const sliders = [];
  function refreshWants() {
    const want = new Set();
    for (const s of sliders) if (s.cur && s.visible) want.add(s.cur.spin);
    const all = new Set([...layers.values()].map(l => l.spin));
    for (const spin of all) spin.want('card', want.has(spin));
  }

  function setupSlider(swiper) {
    if (swiper.__pmsCardSpin) return;
    swiper.__pmsCardSpin = true;
    const s = { swiper, cur: null, curEl: null, visible: true, pending: null };
    sliders.push(s);

    const update = (instant) => {
      const slide = swiper.slides[swiper.activeIndex];
      if (!slide) return;
      const slug = slugOf(slide);
      const img = imgOf(slide);
      const next = img && SLUGS.has(slug) ? layerFor(img, slug) : null;
      if (next === s.cur) return;
      const prev = s.cur;
      // lus: de actieve slide wisselt naar zijn tweeling op dezelfde plek → zonder overvloei overzetten
      const samePlace = prev && next && prev.slug === next.slug &&
        Math.abs(prev.img.getBoundingClientRect().left - next.img.getBoundingClientRect().left) < 2;
      if (prev) hide(prev, instant || samePlace);
      s.cur = next;
      refreshWants();
      if (!next || next.img.hasAttribute('data-stone-held')) return; // de reizende steen tekent hier
      reveal(s, next, instant || samePlace);
    };
    // pas tonen als de video echt een beeld heeft; anders blijft de foto staan
    const reveal = (s, l, instant) => {
      const v = l.spin.video;
      if (hasFrame(v)) return show(l, instant);
      const go = () => { if (s.cur === l && !l.img.hasAttribute('data-stone-held')) show(l, false); };
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => requestAnimationFrame(go));
      else v.addEventListener('timeupdate', function on() { if (v.currentTime > 0) { v.removeEventListener('timeupdate', on); requestAnimationFrame(go); } });
    };
    s.reveal = reveal;
    swiper.on('slideChange', () => update(false));
    ['loopFix', 'update', 'slidesLengthChange'].forEach(ev => swiper.on(ev, () => update(true)));
    new IntersectionObserver(([e]) => { s.visible = e.isIntersecting; refreshWants(); }).observe(swiper.el);
    update(true);
  }

  // Overdracht met stone-travel.js. targets = landingsvlakken (.mineral-slide_visual) van de reizende steen.
  window.pmsCardSpin = {
    // de reizende steen is geland: de actieve kaart neemt het tekenen over, in hetzelfde beeld
    release(targets) {
      for (const s of sliders) {
        const l = s.cur;
        if (!l || !targets.some(t => t.contains(l.img))) continue;
        refreshWants();
        show(l, true);
      }
    },
    // de reizende steen ziet ervan af (video speelt niet): elke slider opnieuw bekijken
    refresh() {
      for (const s of sliders) if (s.cur && !s.cur.on && !s.cur.img.hasAttribute('data-stone-held')) s.reveal(s, s.cur, false);
    },
    // de reizende steen stijgt op: lagen op deze kaarten meteen weg (de steen tekent vanaf hier zelf)
    hold(targets) {
      for (const l of layers.values()) if (targets.some(t => t.contains(l.img))) hide(l, true);
    },
  };

  function init() {
    const blocks = cfg.blocks ? [...document.querySelectorAll(cfg.blocks)] : [document.body];
    blocks.forEach(b => b.setAttribute('data-card-spin', ''));
    let tries = 0;
    const scan = () => {
      let pending = false;
      blocks.forEach(b => b.querySelectorAll('.swiper').forEach(el => {
        if (el.swiper) setupSlider(el.swiper); else pending = true;
      }));
      if (pending && tries++ < 50) setTimeout(scan, 100);
    };
    scan();
    document.addEventListener('visibilitychange', () => { refreshWants(); if (!document.hidden) loop(); });
    // terug uit de back/forward-cache (Safari): video's opnieuw starten
    addEventListener('pageshow', e => { if (e.persisted) { refreshWants(); loop(); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
