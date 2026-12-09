// Stenen op Home (tickets 1244r2th4x6, 1244r2th4x5, 1244r2th5au; Aniek):
// 1. Grotere parallax van de intro-stenen (home-intro_stone), met naloop: de steen loopt zacht uit na het scrollen
//    (op mobiel zachter dan op desktop). Zelfde richtingen als de CSS in de head van Home (nooit richting de tekst:
//    boven de titel omhoog, onder de knoppen omlaag, aan de zijkant heen en weer), uitslag × FACTOR.
//    De CSS-parallax (scroll-timeline) blijft de terugval: dit script zet hem per steen uit (animation: none) en
//    schrijft zelf de losse property `translate`, zodat de centrering en draaiing in `transform` blijven.
// 2. De stenen liggen achter de UI: de hero-inhoud (kaderlijn, cijfers, tekst) en de inhoud van het mineralenblok
//    eronder krijgen z-index 2, boven home-intro_wrap (z-index 1). De sectie-achtergronden blijven eronder.
// 3. Waar een steen achter een lijn of tekst ligt, wordt die licht (merkkleur --swatch--light-150), zoals de lichte
//    hero-titel op de steen: een vaste laag (canvas) tekent de lijnen en letters licht en knipt ze af op de vorm van
//    de stenen, alleen op de donkere delen van de steen (licht op een lichte steen zou slechter leesbaar zijn).
// Minder beweging: niets (de stenen staan stil zoals Webflow ze toont, de CSS-parallax is dan ook uit).
// Het menu (nav.js) meet zelf de pixels onder de balk en wordt al licht boven een donkere steen; na de naloop
// krijgt nav.js één scroll-melding zodat het op de eindstand meet.

import { clamp01, makeLightPainter } from './travel-common.js';

export const MOBILE_MAX = 767;
const FACTOR = 1.75; // grotere uitslag t.o.v. de CSS van 2026-10-21
const DAMP_DESKTOP = 10; // naloop (hoger = strakker); desktop scrolt al zacht via Lenis
const DAMP_MOBILE = 4.5; // mobiel: zachter uitlopen
const LUM_DARK = 0.16, LUM_LIGHT = 0.26; // lichte UI alleen op donkere delen van de steen (contrast navy/licht ≈ gelijk bij 0,205)

// Uitslag per steen (rem) en richting; gelijk aan de head-CSS van Home. Gelezen uit --parallax als de browser
// scroll-timelines kent (dan zet de CSS die), anders uit deze tabel.
const UP = ['is-1', 'is-6', 'is-7', 'is-10'];
const DOWN = ['is-2', 'is-3', 'is-5', 'is-9'];
function tableRem(el, vw) {
  const has = c => el.classList.contains(c);
  if (vw <= 991 && has('is-9')) return 1.25;
  if (vw >= 768 && vw <= 991 && has('is-5')) return 2.25;
  if (has('is-1') || has('is-8') || has('is-5')) return 4;
  if (has('is-6')) return 3;
  if (has('is-10')) return 2.5;
  if (has('is-7')) return 2;
  if (has('is-2')) return 1.75;
  return 2.25;
}

// Licht te tekenen UI: lijnen (randen of dunne vlakken) en teksten
export const UI_LINES = '.home-hero_frame, .home-hero_stat, .featured-minerals-alt_divider, .featured-minerals_divider';
export const UI_TEXTS = '.home-hero_column, .home-hero_stats, .home-intro_group, .featured-minerals-alt_head, .featured-minerals_head';
export const UI_RAISE = '.home-hero_contain, .featured-minerals-alt_contain, .featured-minerals_contain';

export const lightColor = () => getComputedStyle(document.documentElement).getPropertyValue('--swatch--light-150').trim() || '#f0f2f4';

// Lijnen van een element als rechthoeken in schermpixels: elke rand > 0, of het hele element als het een dun
// gevuld vlak is (scheidingslijn als div met achtergrondkleur)
export function lineRects(el) {
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return [];
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.01) return [];
  const bt = parseFloat(cs.borderTopWidth), br = parseFloat(cs.borderRightWidth), bb = parseFloat(cs.borderBottomWidth), bl = parseFloat(cs.borderLeftWidth);
  const out = [];
  if (bt > 0) out.push([r.left, r.top, r.width, bt]);
  if (bb > 0) out.push([r.left, r.bottom - bb, r.width, bb]);
  if (bl > 0) out.push([r.left, r.top, bl, r.height]);
  if (br > 0) out.push([r.right - br, r.top, br, r.height]);
  if (!out.length && Math.min(r.width, r.height) <= 3 && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) out.push([r.left, r.top, r.width, r.height]);
  return out;
}

// Ligt het element (of een ouder tot aan de UI-laag) op een dekkend vlak? Dan is een steen erachter niet te zien
// (bv. de cijfervakken op mobiel) en mag het niet licht worden. Bij een scheidingslijn (dun vlak zonder rand) telt het
// eigen vlak niet: dat is de lijn zelf. Uitkomst per element bewaard tot een resize.
let opaqueCache = new WeakMap();
window.addEventListener('resize', () => { opaqueCache = new WeakMap(); });
const hasBorder = cs => ['Top', 'Right', 'Bottom', 'Left'].some(k => parseFloat(cs[`border${k}Width`]) > 0);
function onOpaque(el) {
  let out = opaqueCache.get(el);
  if (out !== undefined) return out;
  out = false;
  const self = getComputedStyle(el);
  for (let n = hasBorder(self) || !el.matches(UI_LINES) ? el : el.parentElement; n && n !== document.body; n = n.parentElement) {
    const cs = getComputedStyle(n);
    const m = cs.backgroundColor.match(/[\d.]+/g);
    const a = !m || m.length < 3 ? 0 : m.length > 3 ? parseFloat(m[3]) : 1;
    if (a > 0.5 || cs.backgroundImage !== 'none') { out = true; break; }
    if (n.matches(UI_RAISE)) break;
  }
  opaqueCache.set(el, out);
  return out;
}

// Elementen met eigen tekst binnen de UI-blokken (zodat een dekkend vak per tekst telt, niet per blok)
export function textLeaves(selector, within) {
  const out = [];
  for (const root of document.querySelectorAll(selector)) {
    if (within && !within.contains(root)) continue;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      const p = t.parentElement;
      // niet: de lichte kopie van de hero-titel en verborgen schermlezerteksten (1 × 1 px); wél aria-hidden-cijfers (count-up)
      if (!t.data.trim() || !p || p.closest('.home-hero_mask, .is-light, .u-sr-only, .home-intro_stones') || out.includes(p)) continue;
      out.push(p);
    }
  }
  return out;
}

// Dezelfde lijst, maar bijgewerkt als de inhoud verandert (count-up en de inlaadanimatie vervangen tekst door spans)
export function liveLeaves(selector) {
  let list = null;
  const mo = new MutationObserver(() => { list = null; });
  for (const root of document.querySelectorAll(selector)) mo.observe(root, { childList: true, subtree: true, characterData: true });
  return () => (list = list || textLeaves(selector));
}

// Lijnen en teksten licht tekenen binnen `area` (de omtrek van de steen); daarna knipt de aanroeper af op de steen.
// Per tekstelement alleen de eigen tekstknopen (geen dubbel tekenen van geneste elementen).
// color null: elk element in zijn eigen kleur (tekstkleur, randkleur) — voor een steen die bóven de pagina ligt.
const ownText = el => ({ el, own: true });
export function paintUi(ctx, painter, area, lines, texts, color) {
  let any = false;
  ctx.fillStyle = color;
  for (const el of lines) {
    if (onOpaque(el)) continue;
    for (const [x, y, w, h] of lineRects(el)) {
      if (x > area.r || x + w < area.l || y > area.b || y + h < area.t) continue;
      if (!color) { const cs = getComputedStyle(el); ctx.fillStyle = hasBorder(cs) ? cs.borderTopColor : cs.backgroundColor; }
      ctx.fillRect(x, y, w, h);
      any = true;
    }
  }
  for (const el of typeof texts === 'function' ? texts() : texts) {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.left > area.r || r.right < area.l || r.top > area.b || r.bottom < area.t) continue;
    if (onOpaque(el)) continue;
    if (!color) ctx.fillStyle = getComputedStyle(el).color;
    painter.paint(ctx, ownText(el), area);
    any = true;
  }
  return any;
}

// Masker per steenfoto: dekking = dekking van de foto × donkerte (alleen waar licht beter leest dan donker).
// Webflow-CDN stuurt access-control-allow-origin: *, dus de pixels zijn leesbaar; lukt dat niet, dan de foto zelf.
const masks = new Map();
function darkMask(img) {
  const url = img.currentSrc || img.src;
  if (!url) return null;
  let m = masks.get(url);
  if (m) return m.ready ? m.source : null;
  m = { ready: false, source: null };
  masks.set(url, m);
  const copy = new Image();
  copy.crossOrigin = 'anonymous';
  copy.decoding = 'async';
  copy.onload = () => {
    try {
      const s = Math.min(1, 320 / Math.max(copy.naturalWidth, copy.naturalHeight));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(copy.naturalWidth * s));
      cv.height = Math.max(1, Math.round(copy.naturalHeight * s));
      const c = cv.getContext('2d', { willReadFrequently: true });
      c.drawImage(copy, 0, 0, cv.width, cv.height);
      const d = c.getImageData(0, 0, cv.width, cv.height);
      const px = d.data;
      const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const LUT = new Float32Array(256).map((_, i) => lin(i));
      for (let i = 0; i < px.length; i += 4) {
        const L = 0.2126 * LUT[px[i]] + 0.7152 * LUT[px[i + 1]] + 0.0722 * LUT[px[i + 2]];
        px[i + 3] = Math.round(px[i + 3] * clamp01((LUM_LIGHT - L) / (LUM_LIGHT - LUM_DARK)));
      }
      c.putImageData(d, 0, 0);
      m.source = cv;
    } catch { m.source = img; }
    m.ready = true;
    window.dispatchEvent(new Event('pms-stone-mask'));
  };
  copy.onerror = () => { m.source = img; m.ready = true; };
  copy.src = url;
  return null;
}

export function initStoneParallax() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const els = [...document.querySelectorAll('.home-intro_stone')];
  if (!els.length) return;
  const container = els[0].parentElement.closest('.home-intro_stones') || els.find(el => el.offsetParent)?.offsetParent;
  if (!container) return;

  // UI boven de stenen
  for (const el of document.querySelectorAll(UI_RAISE)) {
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.style.zIndex = '2';
  }

  const stones = els.map(el => ({ el, img: el.querySelector('img'), cur: null, P: 0, dir: UP.some(c => el.classList.contains(c)) ? 'up' : DOWN.some(c => el.classList.contains(c)) ? 'down' : 'both', m: null, ox: 0, oy: 0 }));
  for (const s of stones) { s.el.style.animation = 'none'; }

  let vw = 0, vh = 0, rem = 16;
  function measure() {
    vw = window.innerWidth; vh = window.innerHeight;
    rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    for (const s of stones) {
      // --parallax uit de CSS (die staat op de class, ook al staat de animatie uit); anders de tabel
      const css = getComputedStyle(s.el);
      const v = css.getPropertyValue('--parallax').trim();
      const remVal = v.endsWith('rem') ? parseFloat(v) : tableRem(s.el, vw);
      s.P = remVal * rem * FACTOR;
      s.m = css.transform && css.transform !== 'none' ? new DOMMatrixReadOnly(css.transform) : new DOMMatrixReadOnly();
      const o = css.transformOrigin.split(' ').map(parseFloat);
      s.ox = o[0] || 0; s.oy = o[1] || 0;
    }
  }
  measure();
  window.addEventListener('resize', () => { measure(); dirty = true; });

  // Lichte laag
  const overlay = document.createElement('canvas');
  overlay.className = 'stone-parallax_light';
  overlay.setAttribute('aria-hidden', 'true');
  // Niet `fixed` maar in de pagina (ticket 1244r2tky7d, Aniek): iOS Safari schuift de pagina bij snel scrollen al
  // door voordat dit script tekent; een vaste laag liep dan een paar beelden achter (dubbele lijnen en letters). Nu
  // staat de laag op de scrollpositie van het moment van tekenen en schuift hij daarna mee met de pagina zelf.
  Object.assign(overlay.style, { position: 'absolute', left: '0', top: '0', width: '100%', zIndex: '998', pointerEvents: 'none' });
  const mask = document.createElement('canvas');
  const octx = overlay.getContext('2d');
  const mctx = mask.getContext('2d');
  document.body.appendChild(overlay);
  let dpr = 1, cw = 0, ch = 0;
  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cw = Math.round(window.innerWidth * dpr); ch = Math.round(window.innerHeight * dpr);
    for (const c of [overlay, mask]) { c.width = cw; c.height = ch; }
    overlay.style.height = `${window.innerHeight}px`;
  }
  // Laag op de scrollpositie waarop gemeten en getekend is, nooit voorbij het einde van de pagina
  let placedY = null;
  function place(y) {
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    y = Math.min(Math.max(0, y), max);
    if (y !== placedY) { placedY = y; overlay.style.transform = `translate3d(0, ${y}px, 0)`; }
    return y;
  }
  size();
  window.addEventListener('resize', size);
  const painter = makeLightPainter();
  const lines = [...document.querySelectorAll(UI_LINES)];
  const texts = liveLeaves(UI_TEXTS);
  let color = lightColor();

  // Steen op het scherm: layoutvak (offsets t.o.v. de container, zonder transform) + translate + transform om de oorsprong
  function geometry(s, cr) {
    const x = cr.left + s.el.offsetLeft, y = cr.top + s.el.offsetTop, w = s.el.offsetWidth, h = s.el.offsetHeight;
    const M = new DOMMatrix().translateSelf(x + s.ox, y + s.oy + (s.cur || 0)).multiplySelf(s.m).translateSelf(-s.ox, -s.oy);
    const pts = [[0, 0], [w, 0], [0, h], [w, h]].map(([px, py]) => M.transformPoint(new DOMPoint(px, py)));
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { M, w, h, box: { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) } };
  }

  let drawn = false, dirty = true, tick = 0, lastY = -1, settledSent = true, last = performance.now();
  window.addEventListener('pms-stone-mask', () => { dirty = true; });
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min((t - last) / 1000, 0.1);
    last = t;
    if (document.hidden) return;
    const k = 1 - Math.exp(-dt * (vw <= MOBILE_MAX ? DAMP_MOBILE : DAMP_DESKTOP));
    const cr = container.getBoundingClientRect();
    let moving = false;
    for (const s of stones) {
      const h = s.el.offsetHeight;
      if (!h) continue;
      const top = cr.top + s.el.offsetTop; // zonder translate
      const p = clamp01((vh - top) / (vh + h)); // = animation-range: cover
      // Onder de knoppen op mobiel (ticket 1244r2tky7g, Rick): ze komen nog van onder, maar zijn eerder bij hun
      // rustplek vlak onder de knoppen (kwadratisch uitlopen), anders lijken ze bij het blok eronder te horen.
      const down = vw <= MOBILE_MAX ? (1 - p) * (1 - p) : 1 - p;
      const target = s.dir === 'up' ? -2 * s.P * p : s.dir === 'down' ? 2 * s.P * down : s.P * (1 - 2 * p);
      if (s.cur === null) s.cur = target;
      else s.cur += (target - s.cur) * k;
      if (Math.abs(target - s.cur) < 0.05) s.cur = target; else moving = true;
      const v = `0px ${s.cur.toFixed(2)}px`;
      if (s.el.style.translate !== v) { s.el.style.translate = v; dirty = true; }
    }
    // nav.js meet bij scroll; na de naloop nog één keer op de eindstand
    if (moving) settledSent = false;
    else if (!settledSent) { settledSent = true; window.dispatchEvent(new Event('scroll')); }
    if (window.scrollY !== lastY) { lastY = window.scrollY; dirty = true; }
    // zolang er licht getekend staat: af en toe opnieuw (inlaadanimatie, count-up veranderen de tekst zonder scroll)
    if (drawn && ++tick % 10 === 0) dirty = true;
    if (!dirty) return;
    dirty = false;
    paint(cr);
  }

  function clear() {
    if (!drawn) return;
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, cw, ch);
    drawn = false;
  }
  function paint(cr) {
    const geo = [];
    for (const s of stones) {
      if (!s.el.offsetWidth || !s.img) continue;
      const g = geometry(s, cr);
      if (g.box.b < 0 || g.box.t > vh || g.box.r < 0 || g.box.l > vw) continue;
      const src = darkMask(s.img);
      if (!src) continue;
      const op = parseFloat(getComputedStyle(s.el).opacity);
      if (op < 0.01) continue;
      geo.push({ s, g, src, op });
    }
    clear();
    if (!geo.length) return;
    // gemeten rechthoeken zijn t.o.v. het scherm bij window.scrollY; de laag staat op `y` (kan bij het paginaeinde
    // lager zijn), dus alles `dy` verschuiven
    const sy = window.scrollY, dy = sy - place(sy);
    octx.setTransform(dpr, 0, 0, dpr, 0, dy * dpr);
    octx.textBaseline = 'alphabetic';
    painter.begin();
    let any = false;
    for (const { g } of geo) any = paintUi(octx, painter, g.box, lines, texts, color) || any;
    drawn = true;
    if (!any) { clear(); return; }
    // masker: alle stenen (donkere delen), daarna de lichte laag daarop afknippen
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(0, 0, cw, ch);
    for (const { g, src, op } of geo) {
      mctx.setTransform(new DOMMatrix().scaleSelf(dpr, dpr).translateSelf(0, dy).multiplySelf(g.M));
      mctx.globalAlpha = op;
      mctx.drawImage(src, 0, 0, g.w, g.h);
    }
    mctx.globalAlpha = 1;
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.globalCompositeOperation = 'destination-in';
    octx.drawImage(mask, 0, 0);
    octx.globalCompositeOperation = 'source-over';
  }
  document.fonts?.ready.then(() => { color = lightColor(); dirty = true; });
  requestAnimationFrame(frame);
}
