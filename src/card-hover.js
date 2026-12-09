// Card Primary hover: vierkantje, titel, tekst en (CTA, Industry) foto.
// Gebruikt de GSAP die Webflow zelf laadt (Site settings › GSAP); laadt zelf niets.
//
// Webflow-markup (in de component Card Primary):
//   [data-card-hover="card"]     de groep waarop gehoverd wordt
//   [data-card-hover="marker"]   het vierkantje; rust: scale(0), oorsprong linksboven (class)
//   [data-card-hover="title"]    de titel; rust: translateX(-…) (class), hover: 0
//   [data-card-hover="text"]     tekst die bij hover verschijnt als hij in rust height 0 heeft
//   [data-card-hover="image"]    de foto (en de optionele video); zoomen alleen in de varianten uit ZOOM
//
// Waarom geen Webflow Interactions: die stoppen een lopende animatie niet als de andere begint.
// Erin (450 ms) duurt langer dan eruit (250 ms), dus bij een korte hover bleef de kaart in de
// hover-stand hangen. GSAP met overwrite: 'auto' keert altijd terug vanaf de huidige stand.
// Timing: decisions/motion.md (hover: erin langer dan eruit).

const IN = 0.45;
const OUT = 0.25;
const FADE_IN = 0.3;
const FADE_OUT = 0.2;
// Overzichtsbeeld (Europa → uitsnede) is een zoom van ~2,6×: op het tempo van de gewone hover was dat te
// heftig (ticket 1244r2tjfcc, feedback 30-11). Eigen, rustiger tempo en zachte uitloop; vierkantje en titel
// houden IN/OUT.
const OV_IN = 1.2;
const OV_OUT = 0.7;

// Varianten waarin de foto meezoomt. Webflow zet de variant op de kaart als data-wf--card-primary--variant="cta"
// (naam in kleine letters); oudere publicaties gaven data-wf-variant-state met het variant-id. Beide tellen.
const ZOOM = { cta: 1.084, '51efa20c-c7be-48fe-973a-11367f19d622': 1.084, // CTA
  industry: 1.084, 'industry-horizontal-mobile': 1.084 }; // Industry-kaarten (ticket 1244r2th50q)
// Varianten die bij "minder beweging" niet zoomen (CTA ongewijzigd).
const NO_ZOOM_REDUCED = ['industry', 'industry-horizontal-mobile'];

function init() {
  const gsap = window.gsap;
  if (!gsap) return;

  const ease = { in: 'power2.inOut', out: 'power2.inOut', fade: 'sine.inOut', ov: 'power2.out' };
  if (window.CustomEase) {
    gsap.registerPlugin(window.CustomEase);
    ease.in = window.CustomEase.create('pmsHoverIn', '0.75,0,0.5,1');
    ease.out = window.CustomEase.create('pmsHoverOut', '0.5,0,0.75,1');
    ease.fade = window.CustomEase.create('pmsFade', '0.5,0,0.5,1');
    ease.ov = window.CustomEase.create('pmsOverview', '0.35,0,0.2,1');
  }

  // Kaarten zonder link of knop (bv. een toepassing zonder industrie) reageren niet: ze zijn niet klikbaar.
  // Uitzondering: varianten waarvan de hovertekst de inhoud is (Certificate: naam van de norm, nooit klikbaar).
  // (Binnen init: dit script draait als gewoon script, alles op het bovenste niveau is globaal.)
  const hoverWithoutLink = ['certificate'];
  const variantOf = (card) => {
    const named = card.closest('[data-wf--card-primary--variant]');
    if (named) return named.getAttribute('data-wf--card-primary--variant');
    return card.closest('[data-wf-variant-state]')?.getAttribute('data-wf-variant-state') || '';
  };

  // Alleen met een muis en vanaf tablet; op mobiel regelt Webflow Interactions de CTA (scroll).
  const canHover = window.matchMedia('(hover: hover) and (min-width: 768px)');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  document.querySelectorAll('[data-card-hover="card"]').forEach((card) => {
    const part = (name) => card.querySelector(`[data-card-hover="${name}"]`);
    const marker = part('marker');
    const title = part('title');
    const text = part('text');
    // Foto en (optioneel) video zoomen samen.
    const images = Array.from(card.querySelectorAll('[data-card-hover="image"]'));
    // Overzichtsbeeld (optioneel, bv. heel Europa boven de kaartuitsnede): zoomt bij hover in tot het precies
    // het hoofdbeeld is en fadet dan weg. data-card-overview-zoom = "schaal x y" (vast punt als fractie).
    const overview = part('overview');
    const zoomSpec = overview ? (overview.getAttribute('data-card-overview-zoom') || '').trim().split(/\s+/).map(Number) : [];
    const ov = overview && zoomSpec.length === 3 && zoomSpec.every((n) => n > 0) ? { el: overview, S: zoomSpec[0], fx: zoomSpec[1], fy: zoomSpec[2] } : null;
    const parts = [marker, title, text, ...images, overview].filter(Boolean);

    const variant = variantOf(card);
    const clickable = !!card.querySelector('.clickable_wrap a[href], .clickable_wrap button');
    if (!clickable && !hoverWithoutLink.includes(variant)) return;
    const zoom = reduce.matches && NO_ZOOM_REDUCED.includes(variant) ? 1 : ZOOM[variant] || 1;
    // Ruststand van de titel uit de class (niet uit een GSAP-cache van een eerdere animatie): inline
    // transform even weg en de matrix lezen. Opnieuw bij elke hover die vanuit rust begint (breakpoints).
    let restX = 0;
    const readRest = () => {
      if (!title) return;
      const inline = title.style.transform;
      title.style.transform = '';
      const m = getComputedStyle(title).transform;
      restX = m && m !== 'none' ? new DOMMatrixReadOnly(m).m41 : 0;
      title.style.transform = inline;
    };
    readRest();
    const reveal = !!text && text.getBoundingClientRect().height === 0;

    // Vierkantje en titel bewegen als één geheel (één voortgang p van 0 naar 1), zodat het vierkantje
    // nooit over de titel kan vallen, ook niet bij een onderbroken of heel snelle hover (ticket 1244r2tjf9x).
    // Eindstand titel: zijn plek in de opbouw, of zoveel verder dat er minstens MIN_GAP px tussen het
    // (volle) vierkantje en de titel zit; zo blijft het ook goed als het vierkantje groter wordt.
    const MIN_GAP = 2;
    const sync = { p: 0 };
    let hoverX = 0;
    const measureHoverX = () => {
      if (!marker || !title) return 0;
      const mRight = marker.getBoundingClientRect().left + marker.offsetWidth; // schaal vanuit links: left = plek in de opbouw
      const tm = getComputedStyle(title).transform;
      const tLeft = title.getBoundingClientRect().left - (tm && tm !== 'none' ? new DOMMatrixReadOnly(tm).m41 : 0);
      return Math.max(0, MIN_GAP - (tLeft - mRight));
    };
    const canOverview = window.matchMedia('(hover: hover) and (min-width: 992px)');
    const ovOn = () => !!ov && canOverview.matches;
    // Vast punt van de zoom in px binnen het vak (object-fit: cover, gecentreerd).
    const ovOrigin = () => {
      const w = ov.el.offsetWidth; const h = ov.el.offsetHeight;
      const nw = ov.el.naturalWidth || w; const nh = ov.el.naturalHeight || h;
      const k = Math.max(w / nw, h / nh);
      return `${(w - nw * k) / 2 + ov.fx * nw * k}px ${(h - nh * k) / 2 + ov.fy * nh * k}px`;
    };
    // Overzicht vloeit over in de uitsnede, maar pas als de uitsnede (schaal sc / S) het hele vak vult:
    // eerder zie je door het vervagende overzicht de randen van de kleinere uitsnede (ticket 1244r2tky53).
    // Het hoofdbeeld vult het vak vanaf sc = S, dus vanaf p = (S - 1) / (S · zoom - 1).
    const FADE_FROM = ov ? Math.min(0.85, Math.max(0.3, (ov.S - 1) / (ov.S * (ZOOM[variant] || 1) - 1))) : 0.3;
    const FADE_TO = 1; // helemaal weg aan het eind van de zoom
    const ovs = { p: 0 }; // eigen voortgang van het overzicht (eigen tempo)
    const drawOv = () => {
      if (!ovOn()) return;
      const sc = 1 + (ov.S * zoom - 1) * ovs.p; // schaal van het overzicht
      const origin = ovOrigin();
      const f = Math.min(1, Math.max(0, (ovs.p - FADE_FROM) / (FADE_TO - FADE_FROM)));
      gsap.set(ov.el, { scale: sc, transformOrigin: origin, opacity: 1 - f });
      // Hoofdbeeld (en video) lopen precies gelijk met het overzicht: zelfde vast punt, schaal sc / S.
      if (images.length) gsap.set(images, { scale: sc / ov.S, transformOrigin: origin });
    };
    const draw = () => {
      if (marker) gsap.set(marker, { scale: sync.p, transformOrigin: '0% 0%' });
      if (title) gsap.set(title, { x: restX + (hoverX - restX) * sync.p });
    };
    const syncOverview = () => {
      if (!ov) return;
      ov.el.style.display = canOverview.matches ? '' : 'none';
    };
    syncOverview();
    canOverview.addEventListener('change', syncOverview);

    const play = (on) => {
      if (!canHover.matches) return;
      const still = reduce.matches;
      const move = { duration: still ? 0 : on ? IN : OUT, ease: on ? ease.in : ease.out, overwrite: 'auto' };
      const fade = { duration: still ? 0 : on ? FADE_IN : FADE_OUT, ease: ease.fade, overwrite: 'auto' };
      if (on && sync.p === 0 && !gsap.isTweening(sync)) readRest();
      if (on) hoverX = measureHoverX();
      // Terug in rust: inline transforms weg, zodat de classes weer gelden (ook na een breakpointwissel).
      const done = () => {
        draw();
        if (sync.p === 0) gsap.set([marker, title].filter(Boolean), { clearProps: 'transform' });
      };
      gsap.to(sync, { ...move, p: on ? 1 : 0, onUpdate: draw, onComplete: done });
      if (ovOn()) {
        const ovDone = () => { drawOv(); if (ovs.p === 0) gsap.set([ov.el, ...images], { clearProps: 'transform,opacity' }); };
        gsap.to(ovs, { duration: still ? 0 : on ? OV_IN : OV_OUT, ease: ease.ov, overwrite: 'auto', p: on ? 1 : 0, onUpdate: drawOv, onComplete: ovDone });
      }
      if (reveal) {
        gsap.to(text, { ...move, height: on ? 'auto' : 0 });
        gsap.to(text, { ...fade, opacity: on ? 1 : 0 });
      }
      if (images.length && zoom !== 1 && !ovOn()) gsap.to(images, { ...move, scale: on ? zoom : 1 });
    };

    card.addEventListener('mouseenter', () => play(true));
    card.addEventListener('mouseleave', () => play(false));
    // Toetsenbord: alleen bij zichtbare focus, niet na een muisklik.
    card.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) play(true); });
    card.addEventListener('focusout', (e) => { if (!card.contains(e.relatedTarget)) play(false); });

    // Naar mobiel of terug: inline stijlen weg, zodat de classes en Webflow Interactions weer gelden.
    canHover.addEventListener('change', () => { gsap.killTweensOf([sync, ovs]); sync.p = 0; ovs.p = 0; gsap.set(parts, { clearProps: 'all' }); syncOverview(); });
  });
}

if (document.readyState === 'complete') init();
else window.addEventListener('load', init);
