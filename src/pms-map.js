// PMS Map: één script voor alle kaarten (Webflow-component "Map", variant Europe / World / World Wide).
// Kaartsysteem optie C (ClickUp 1244r2tjej6), Aniek Velthuizen, uitgevoerd door Claude, 2026-11-30.
// Vervangt de kaartlagen van contact-map.js, story-map.js en network-map.js.
//
// Bron van alles is het CMS: Map Places (Name, Coordinates "lat, lng", Shape, Type Point/Office, kantoorvelden) en
// Map Routes (From/To = Map Places). Per kaart-exemplaar kiest de redacteur met "Select items" welke plekken en routes erop
// staan. Dit script leest die lijst-items (verborgen DOM) en tekent:
//   - de kaartfoto op de juiste plek (vaste kalibratie per foto, data-map-bounds) met een "view" (geografisch kader) en fit
//     cover/contain, of zonder view als object-fit: cover met de object-position uit de CSS (Services, ±0 px t.o.v. vroeger);
//   - raster (optioneel, met letters/cijfers langs de rand) en een lichtvlek onder de muis;
//   - punten in vier vormen (vierkant, rond, driehoek, ruit), met of zonder kader (per foto);
//   - routes: stippelbogen tussen twee plekken die allebei op deze kaart staan, tekenen in na de punten;
//   - kantoren: naam (hoek zonder botsing), klikbaar met adreskaart, vizier dat met meelopende coördinaten van kantoor naar
//     kantoor springt (vanzelf, tot er een adreskaart open is);
//   - daarna lichten de punten om de beurt op (bij veel punten 1–3 tegelijk willekeurig), pauze buiten beeld;
//   - klok (Nederlandse tijd) en coördinaten in de hoeken (optioneel).
// Minder beweging: alles staat meteen in de eindstand, geen lussen. Zonder script: alleen de foto (cover).
// Waarom een script en geen IX3: punten komen uit het CMS en moeten via lat/lng op een foto geprojecteerd worden; IX3 kent
// geen lus "zolang in beeld" en geen lichtvlek die de muis volgt. Tekstreveals van de secties blijven IX3. Laadt niets zelf.
//
// Markup (Webflow, binnen .map_wrap):
//   img[data-map-bounds="west north east south"][data-map-px="w h"]   één per variant; de zichtbare telt
//       optioneel data-map-view (standaardkader), data-map-grid="dLon dLat lon0 lat0", data-map-point (px in de foto),
//       data-map-ring (kader om een punt: factor, 0 = geen), data-map-office (px in de foto)
//   .map_wrap[data-map-view][data-map-view-compact][data-map-fit]     props View / View Tablet & Mobile / Fit (leeg = foto)
//   [data-map-flag="grid" | "labels" | "card"]                         booleans via zichtbaarheid (props Grid, Grid Labels, Open First Card)
//   [data-map-place] data-coords data-shape data-type data-name data-slug data-company data-address data-email data-phone data-website
//   [data-map-route] data-from data-to data-from-slug data-to-slug
//   [data-map-card-template]  adreskaart (Webflow-opmaak) die per kantoor gekloond wordt
//   [data-map-time] [data-map-coords]   hoekteksten (ook buiten de Map in dezelfde sectie, bv. Contact)
//   [data-map-avoid]  in dezelfde sectie: hier komt geen adreskaart of naam overheen (formulier op Contact)
//   [data-map-cards]  in dezelfde sectie: adreskaarten komen hierin i.p.v. in de Map (Contact, ≤ 991 in de flow)

(() => {
  const EASE = 'cubic-bezier(0.75, 0, 0.5, 1)';
  const EASE_IN = 'cubic-bezier(0.5, 0, 0.75, 1)';
  const EASE_OUT = 'cubic-bezier(0.25, 1, 0.5, 1)';
  const NS = 'http://www.w3.org/2000/svg';
  const FLARE_RADIUS = '15rem';
  const FLARE_COLOR = 'rgba(255, 255, 255, 0.95)';
  const FLARE_FOLLOW = 0.06;
  const HOLD_MS = 2600;   // vizier blijft zo lang op een kantoor
  const MOVE_MS = 1300;   // vizier schuift naar het volgende kantoor
  const STEP_MS = 1100;   // punten om de beurt
  const MANY = 20;        // meer punten: willekeurig 1–3 tegelijk (zoals de netwerkkaart)
  const MIN_POINT = 5, MIN_OFFICE = 10; // px
  const GAP = 18, EDGE = 14; // adreskaart: px van het kantoor / van de rand

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const compactMq = window.matchMedia('(max-width: 991px)');
  const phoneMq = window.matchMedia('(max-width: 767px)');
  const canAnimate = () => !reduce.matches && 'animate' in Element.prototype;

  function play(el, frames, opts) {
    const a = el.animate(frames, { fill: 'both', ...opts });
    a.finished.then(() => {
      const last = frames[frames.length - 1];
      for (const k in last) if (k !== 'offset' && k !== 'easing') el.style[k] = last[k];
      a.cancel();
    }).catch(() => {});
    return a;
  }
  const wait = (ms) => new Promise((r) => window.setTimeout(r, ms));
  const nums = (s) => (s || '').trim().split(/[\s,]+/).map(Number).filter((n) => !Number.isNaN(n));
  const ease3 = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // "51.8125, 4.9667" (komma als decimaal mag: "51,8125; 4,9667"). Ongeldig of buiten bereik = null.
  function coords(s) {
    if (!s) return null;
    let t = s.trim().replace(/[()°NnEe]/g, '');
    let parts = t.includes(';') ? t.split(';') : t.split(/,\s+|\s+/);
    if (parts.length !== 2) { const c = t.split(','); if (c.length === 2) parts = c; else if (c.length === 4) parts = [c[0] + '.' + c[1], c[2] + '.' + c[3]]; }
    if (parts.length !== 2) return null;
    const [lat, lng] = parts.map((p) => parseFloat(p.trim().replace(',', '.')));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  }

  function dms(v, pos, neg) {
    const a = Math.abs(v);
    let d = Math.floor(a), m = Math.round((a - d) * 60);
    if (m === 60) { d += 1; m = 0; }
    return `${d}°${String(m).padStart(2, '0')}′ ${v >= 0 ? pos : neg}`;
  }
  const readout = (lat, lng) => `${dms(lat, 'N', 'S')}, ${dms(lng, 'E', 'W')}`;

  function nlTime() {
    const now = new Date();
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map((x) => [x.type, x.value]));
    const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    const off = Math.round((local - Math.floor(now.getTime() / 1000) * 1000) / 60000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${off >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  }

  // Vormen, getekend rond (0,0) met maat s (zijde van het vierkant; andere vormen optisch even groot).
  function shapeEl(kind, s, cls) {
    let el;
    const h = s / 2;
    if (kind === 'circle') { el = document.createElementNS(NS, 'circle'); el.setAttribute('r', (h * 1.12).toFixed(2)); }
    else if (kind === 'triangle') {
      el = document.createElementNS(NS, 'polygon');
      const w = s * 1.3, t = s * 1.15; // zwaartepunt op (0,0): top op -2/3 t
      el.setAttribute('points', `0,${(-2 * t / 3).toFixed(2)} ${(w / 2).toFixed(2)},${(t / 3).toFixed(2)} ${(-w / 2).toFixed(2)},${(t / 3).toFixed(2)}`);
    } else if (kind === 'diamond') {
      el = document.createElementNS(NS, 'polygon');
      const d = h * 1.38;
      el.setAttribute('points', `0,${-d} ${d},0 0,${d} ${-d},0`);
    } else { el = document.createElementNS(NS, 'rect'); el.setAttribute('x', -h); el.setAttribute('y', -h); el.setAttribute('width', s); el.setAttribute('height', s); }
    el.setAttribute('class', cls);
    return el;
  }
  const SHAPES = { square: 'square', circle: 'circle', round: 'circle', triangle: 'triangle', diamond: 'diamond', ruit: 'diamond' };

  // Boog tussen twee punten (zelfde vorm als World v3): bocht naar het noorden; bij een (bijna) noord-zuidlijn naar het oosten.
  function arcPath(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1;
    let nx = -dy / L, ny = dx / L;
    if ((Math.abs(ny) >= 0.35 && ny > 0) || (Math.abs(ny) < 0.35 && nx < 0)) { nx = -nx; ny = -ny; }
    const b = 0.22 * L;
    const f = (n) => n.toFixed(1);
    return `M ${f(x0)} ${f(y0)} C ${f(x0 + dx / 3 + nx * b)} ${f(y0 + dy / 3 + ny * b)} ${f(x0 + 2 * dx / 3 + nx * b)} ${f(y0 + 2 * dy / 3 + ny * b)} ${f(x1)} ${f(y1)}`;
  }

  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom <= 0 || r.top >= window.innerHeight) return false;
    // Story Slides: bedekt door de volgende sticky dia?
    const slide = el.closest('.story-slide_wrap');
    const next = slide && slide.nextElementSibling;
    return !(next && next.getBoundingClientRect().top <= 0);
  };

  function setup(wrap) {
    if (wrap.dataset.mapReady) return;
    const imgs = [...wrap.querySelectorAll('img[data-map-bounds]')];
    const pick = () => imgs.find((i) => getComputedStyle(i).display !== 'none') || imgs[0];
    let img = pick();
    if (!img) return;
    wrap.dataset.mapReady = 'true';
    const section = wrap.closest('section, .story-slide_wrap, .contact-map_wrap') || wrap.parentElement;
    const flag = (k) => !!wrap.querySelector(`[data-map-flag="${k}"]`);

    // ---------- data ----------
    const places = [...wrap.querySelectorAll('[data-map-place]')].map((d, i) => {
      const c = coords(d.dataset.coords);
      if (!c) return null;
      const type = (d.dataset.type || '').toLowerCase() === 'office' ? 'office' : 'point';
      return {
        i, ...c, type, slug: d.dataset.slug || `p${i}`, name: (d.dataset.name || '').trim(),
        shape: SHAPES[(d.dataset.shape || '').toLowerCase()] || 'square', data: d.dataset,
      };
    }).filter(Boolean);
    const bySlug = new Map(places.map((p) => [p.slug, p]));
    const routes = [...wrap.querySelectorAll('[data-map-route]')].map((d) => {
      const a = bySlug.get(d.dataset.fromSlug), b = bySlug.get(d.dataset.toSlug);
      return a && b && a !== b ? { a, b } : null; // alleen als beide plekken op deze kaart staan
    }).filter(Boolean);
    const offices = places.filter((p) => p.type === 'office');
    const points = places.filter((p) => p.type === 'point');

    // ---------- lagen ----------
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'map_svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('preserveAspectRatio', 'none');
    const g = (cls, parent = svg) => { const e = document.createElementNS(NS, 'g'); e.setAttribute('class', cls); parent.appendChild(e); return e; };
    const defs = document.createElementNS(NS, 'defs'); svg.appendChild(defs);
    const gGrid = g('map-grid'), gRoutes = g('map-routes'), gPts = g('map-points'), gTarget = g('map-target');
    img.after(svg);
    const hud = document.createElement('div'); hud.className = 'map_hud'; svg.after(hud); // namen, knoppen, rasterlabels
    const cardHost = (section && section.querySelector('[data-map-cards]')) || hud;
    const inContactCards = cardHost !== hud && cardHost.classList.contains('contact-map_cards');
    const timeEls = [...new Set([...wrap.querySelectorAll('[data-map-time]'), ...(section ? section.querySelectorAll('[data-map-time], [data-contact-map-time]') : [])])];
    const coordEls = [...new Set([...wrap.querySelectorAll('[data-map-coords]'), ...(section ? section.querySelectorAll('[data-map-coords], [data-contact-map-coords]') : [])])];
    const metaBox = wrap.querySelector('.map_meta');

    // ---------- geometrie ----------
    let geo = null; // { b:[w,n,e,s], iw, ih, kx, ky, m, left, top }
    function calibrate() {
      const b = nums(img.dataset.mapBounds);
      const px = nums(img.dataset.mapPx);
      const iw = px[0] || img.naturalWidth, ih = px[1] || img.naturalHeight;
      return { b, iw, ih, kx: iw / (b[2] - b[0]), ky: ih / (b[1] - b[3]) };
    }
    function band() { // Contact ≤ 991: de kaart vult een band bovenaan (ruimte boven de adreskaart), daaronder loopt hij door
      const contain = section && section.classList.contains('contact-map_wrap') && section.querySelector('.contact-map_contain');
      if (!contain || !compactMq.matches) return 0;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      return (parseFloat(getComputedStyle(contain).paddingTop) || 0) + 0.5 * rem;
    }
    // Wereldkaart ≤ 991: altijd de hele wereld over de breedte (Figma mobiel: Services en About tonen de hele wereld),
    // gecentreerd in de ruimte boven de tekst van de dia. Geldt voor elke World-kaart, zonder instelling (2026-12-09).
    const WORLD_LAT = [84, -57]; // noordkust Groenland tot Kaap Hoorn
    function freeHeight(H) {
      const ct = wrap.closest('.story-slide_wrap')?.querySelector('.story-slide_contain');
      if (!ct) return H;
      const t = ct.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      return t > H * 0.35 && t < H ? t : H;
    }
    function layout() {
      const now = pick();
      if (now !== img) { img = now; now.after(svg); svg.after(hud); }
      const c = calibrate();
      const W = wrap.clientWidth, H = wrap.clientHeight;
      if (!W || !H || !c.iw) return false;
      const worldCompact = compactMq.matches && img.classList.contains('map_img-world');
      const viewStr = worldCompact ? `${c.b[0]} ${WORLD_LAT[0]} ${c.b[2]} ${WORLD_LAT[1]}`
        : (compactMq.matches && wrap.dataset.mapViewCompact) || wrap.dataset.mapView || img.dataset.mapView || '';
      const v = nums(viewStr);
      const fit = worldCompact ? 'contain' : (wrap.dataset.mapFit || img.dataset.mapFit || 'cover').trim().toLowerCase();
      let m, left, top;
      if (v.length === 4) {
        const vx0 = (v[0] - c.b[0]) * c.kx, vx1 = (v[2] - c.b[0]) * c.kx;
        const vy0 = (c.b[1] - v[1]) * c.ky, vy1 = (c.b[1] - v[3]) * c.ky;
        const vw = vx1 - vx0, vh = vy1 - vy0;
        const bh = worldCompact ? freeHeight(H) : band() || H;
        m = fit === 'contain' ? Math.min(W / vw, bh / vh) : Math.max(W / vw, bh / vh);
        left = W / 2 - ((vx0 + vx1) / 2) * m;
        top = bh / 2 - ((vy0 + vy1) / 2) * m;
        if (fit !== 'contain') { // geen lege rand als de foto groot genoeg is
          const sw = c.iw * m, sh = c.ih * m;
          if (sw >= W) left = Math.min(0, Math.max(W - sw, left));
          if (sh >= H) top = Math.min(0, Math.max(H - sh, top));
        }
      } else { // object-fit: cover + object-position uit de CSS (zoals de foto zonder script)
        m = Math.max(W / c.iw, H / c.ih);
        const pos = getComputedStyle(img).objectPosition.split(/\s+/);
        const frac = (p, free) => (p && p.endsWith('%') ? parseFloat(p) / 100 : free ? (parseFloat(p) || 0) / free : 0.5);
        left = (W - c.iw * m) * frac(pos[0], W - c.iw * m);
        top = (H - c.ih * m) * frac(pos[1], H - c.ih * m);
      }
      geo = { ...c, m, left, top, W, H };
      const box = { left: `${left}px`, top: `${top}px`, width: `${c.iw * m}px`, height: `${c.ih * m}px` };
      Object.assign(img.style, box, { right: 'auto', bottom: 'auto', maxWidth: 'none', objectFit: 'fill' });
      // De foto staat ingezoomd (breder dan het scherm); "100vw" liet de browser een te klein bestand kiezen.
      // Boven 1440 de echte breedte als sizes; tot en met 1440 blijft 100vw, zodat laptops, mobiel
      // en PageSpeed (meet op 1350) hetzelfde bestand laden als voorheen (ticket 1244r2th599).
      if (window.innerWidth > 1440) { const want = `${Math.ceil(c.iw * m)}px`; if (img.sizes !== want) img.sizes = want; }
      // overflow inline: Webflow's svg:not(:root){overflow:hidden} wint van .map_svg; het raster loopt buiten de foto door.
      Object.assign(svg.style, box, { overflow: 'visible' });
      svg.setAttribute('viewBox', `0 0 ${c.iw} ${c.ih}`);
      return true;
    }
    const ix = (lng) => (lng - geo.b[0]) * geo.kx; // fotopixels
    const iy = (lat) => (geo.b[1] - lat) * geo.ky;
    const sx = (lng) => geo.left + ix(lng) * geo.m;  // pixels in de wrap
    const sy = (lat) => geo.top + iy(lat) * geo.m;

    if (!layout()) { wrap.dataset.mapReady = ''; return; }

    // ---------- tekenen ----------
    const sizes = () => {
      const pt = +img.dataset.mapPoint || 12, of = +img.dataset.mapOffice || pt * 2;
      return { pt: Math.max(pt, MIN_POINT / geo.m), of: Math.max(of, MIN_OFFICE / geo.m), ring: img.dataset.mapRing === undefined ? 2 : +img.dataset.mapRing };
    };
    places.forEach((p) => {
      p.g = g(`map-pt is-${p.type}`, gPts);
      p.g.dataset.slug = p.slug;
      if (p.type === 'point') {
        p.hit = shapeEl('square', 1, 'map-hit'); p.g.appendChild(p.hit); // hovervlak: 0,75rem rondom groter
        p.frame = shapeEl(p.shape, 1, 'map-frame'); p.g.appendChild(p.frame);
      }
      p.sq = shapeEl(p.shape, 1, 'map-shape'); p.g.appendChild(p.sq);
    });
    function drawPoints() {
      const z = sizes();
      places.forEach((p) => {
        const s = p.type === 'office' ? z.of : z.pt;
        const fresh = shapeEl(p.shape, s, 'map-shape');
        for (const a of ['x', 'y', 'width', 'height', 'r', 'points']) { const v = fresh.getAttribute(a); if (v !== null) p.sq.setAttribute(a, v); }
        if (p.frame) {
          p.frame.style.display = z.ring ? '' : 'none';
          const fr = shapeEl(p.shape, s * (z.ring || 1), 'map-frame');
          for (const a of ['x', 'y', 'width', 'height', 'r', 'points']) { const v = fr.getAttribute(a); if (v !== null) p.frame.setAttribute(a, v); }
        }
        if (p.hit) { const hs = Math.max(s * Math.max(z.ring, 1), s) + 24 / geo.m; for (const [k, v] of [['x', -hs / 2], ['y', -hs / 2], ['width', hs], ['height', hs]]) p.hit.setAttribute(k, v); }
        p.x = ix(p.lng); p.y = iy(p.lat); p.s = s;
        p.g.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`);
      });
    }
    drawPoints();

    // Routes: stippelboog met een intekenmasker; rond de punten uitgespaard.
    const holes = document.createElementNS(NS, 'mask');
    const maskId = `map-m${Math.random().toString(36).slice(2, 8)}`;
    holes.id = `${maskId}-pts`; holes.setAttribute('maskUnits', 'userSpaceOnUse');
    defs.appendChild(holes);
    gRoutes.setAttribute('mask', `url(#${holes.id})`);
    routes.forEach((r, i) => {
      r.path = document.createElementNS(NS, 'path'); r.path.setAttribute('class', 'map-route');
      const mk = document.createElementNS(NS, 'mask'); mk.id = `${maskId}-r${i}`; mk.setAttribute('maskUnits', 'userSpaceOnUse');
      r.reveal = document.createElementNS(NS, 'path'); r.reveal.setAttribute('class', 'map-route-reveal'); r.reveal.setAttribute('pathLength', '1');
      mk.appendChild(r.reveal); defs.appendChild(mk);
      r.path.setAttribute('mask', `url(#${mk.id})`);
      gRoutes.appendChild(r.path);
    });
    function drawRoutes() {
      holes.innerHTML = '';
      const all = document.createElementNS(NS, 'rect');
      for (const [k, v] of [['x', 0], ['y', 0], ['width', geo.iw], ['height', geo.ih], ['fill', '#fff']]) all.setAttribute(k, v);
      holes.appendChild(all);
      for (const k of ['x', 'y', 'width', 'height']) holes.setAttribute(k, k === 'width' ? geo.iw : k === 'height' ? geo.ih : 0);
      const z = sizes();
      places.forEach((p) => {
        const cut = shapeEl('square', (p.type === 'office' ? p.s * 1.6 : p.s * Math.max(z.ring, 1)) + 4 / geo.m, '');
        cut.setAttribute('transform', `translate(${p.x} ${p.y})`); cut.setAttribute('fill', '#000');
        holes.appendChild(cut);
      });
      const dash = 4 / geo.m, w = 1 / geo.m;
      routes.forEach((r) => {
        const d = arcPath(r.a.x, r.a.y, r.b.x, r.b.y);
        r.path.setAttribute('d', d); r.reveal.setAttribute('d', d);
        r.path.style.strokeDasharray = `${dash} ${dash}`; r.path.style.strokeWidth = `${w}`;
        r.reveal.style.strokeWidth = `${14 / geo.m}`;
        r.path.parentNode && r.reveal.closest('mask') && ['x', 'y', 'width', 'height'].forEach((k) => r.reveal.closest('mask').setAttribute(k, k === 'width' ? geo.iw : k === 'height' ? geo.ih : 0));
      });
    }
    drawRoutes();

    // Raster (optioneel): lijnen elke dLon/dLat graden, over de hele foto.
    const grid = flag('grid') ? nums(img.dataset.mapGrid) : [];
    let lines = { v: [], h: [] };
    function drawGrid() {
      gGrid.innerHTML = ''; lines = { v: [], h: [] };
      if (grid.length < 2) return;
      const [dLon, dLat, lon0 = 0, lat0 = 0] = grid;
      // Over de hele kaart, ook buiten de foto (wereldkaart ≤ 991 staat kleiner dan de dia: raster loopt door op navy).
      const x0 = Math.min(0, -geo.left / geo.m), x1 = Math.max(geo.iw, (geo.W - geo.left) / geo.m);
      const y0 = Math.min(0, -geo.top / geo.m), y1 = Math.max(geo.ih, (geo.H - geo.top) / geo.m);
      const lngMin = geo.b[0] + x0 / geo.kx, lngMax = geo.b[0] + x1 / geo.kx;
      const latMax = geo.b[1] - y0 / geo.ky, latMin = geo.b[1] - y1 / geo.ky;
      for (let lng = lon0 + Math.ceil((lngMin - lon0) / dLon) * dLon; lng <= lngMax; lng += dLon) {
        const l = document.createElementNS(NS, 'line'); const x = ix(lng);
        for (const [k, v] of [['x1', x], ['x2', x], ['y1', y0], ['y2', y1], ['class', 'map-line map-v']]) l.setAttribute(k, v);
        gGrid.appendChild(l); lines.v.push({ el: l, x });
      }
      for (let lat = lat0 + Math.floor((latMax - lat0) / dLat) * dLat; lat >= latMin; lat -= dLat) {
        const l = document.createElementNS(NS, 'line'); const y = iy(lat);
        for (const [k, v] of [['y1', y], ['y2', y], ['x1', x0], ['x2', x1], ['class', 'map-line map-h']]) l.setAttribute(k, v);
        gGrid.appendChild(l); lines.h.push({ el: l, y });
      }
    }
    drawGrid();

    // Rasterlabels (letters boven, cijfers links) horen bij de rand van de kaart, niet bij de foto.
    const gridLabels = grid.length >= 2 && flag('labels');
    const labelBox = document.createElement('div'); labelBox.className = 'map_grid-labels'; hud.appendChild(labelBox);
    function drawLabels() {
      labelBox.innerHTML = '';
      if (!gridLabels) return;
      const xs = [0, ...lines.v.map((l) => geo.left + l.x * geo.m).filter((x) => x > 0 && x < geo.W), geo.W];
      const ys = [0, ...lines.h.map((l) => geo.top + l.y * geo.m).filter((y) => y > 0 && y < geo.H), geo.H];
      let n = 0;
      for (let k = 0; k < xs.length - 1; k++) {
        const w = xs[k + 1] - xs[k]; if (w < 36) continue;
        const t = document.createElement('span'); t.className = 'map_grid-label is-col';
        t.textContent = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[n++] || ''; t.style.left = `${(xs[k] + xs[k + 1]) / 2}px`;
        labelBox.appendChild(t);
      }
      n = 0;
      for (let k = 0; k < ys.length - 1; k++) {
        const h = ys[k + 1] - ys[k]; if (h < 36) continue;
        const t = document.createElement('span'); t.className = 'map_grid-label is-row';
        t.textContent = String(++n); t.style.top = `${(ys[k] + ys[k + 1]) / 2}px`;
        labelBox.appendChild(t);
      }
    }
    drawLabels();

    // ---------- kantoren: knop + naam, vizier, adreskaart ----------
    const template = wrap.querySelector('[data-map-card-template]');
    let target = null, targetFrame = null;
    if (offices.length) {
      target = gTarget;
      const cv = document.createElementNS(NS, 'line'); cv.setAttribute('class', 'map-cross map-cross-v');
      const ch = document.createElementNS(NS, 'line'); ch.setAttribute('class', 'map-cross map-cross-h');
      targetFrame = document.createElementNS(NS, 'rect'); targetFrame.setAttribute('class', 'map-frame map-target-frame');
      target.append(cv, ch, targetFrame);
    }
    function drawTarget() {
      if (!target) return;
      const [cv, ch] = target.querySelectorAll('line');
      const big = (geo.iw + geo.ih) * 2;
      cv.setAttribute('x1', 0); cv.setAttribute('x2', 0); cv.setAttribute('y1', -big); cv.setAttribute('y2', big);
      ch.setAttribute('y1', 0); ch.setAttribute('y2', 0); ch.setAttribute('x1', -big); ch.setAttribute('x2', big);
      const f = sizes().of * 1.5;
      for (const [k, v] of [['x', -f / 2], ['y', -f / 2], ['width', f], ['height', f]]) targetFrame.setAttribute(k, v);
    }
    drawTarget();

    const tel = (s) => (s || '').replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
    offices.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'map_marker';
      btn.setAttribute('aria-label', `${p.name || p.data.company || 'Office'}: show address`);
      btn.setAttribute('aria-expanded', 'false');
      const lab = document.createElement('span'); lab.className = 'map_marker_label'; lab.setAttribute('aria-hidden', 'true');
      lab.textContent = p.name; btn.appendChild(lab);
      hud.appendChild(btn); p.btn = btn; p.label = lab;
      if (template) {
        const c = template.cloneNode(true);
        c.removeAttribute('data-map-card-template');
        c.classList.add(inContactCards ? 'contact-map_card' : 'map_card');
        if (inContactCards) c.classList.remove('map_card');
        const set = (sel, text, href) => {
          const el = c.querySelector(sel); if (!el) return;
          const row = el.closest('[data-map-row]') || el;
          if (!text) { row.remove(); return; }
          const t = el.querySelector('[data-map-text]') || el; t.textContent = text;
          if (href && el.tagName === 'A') el.setAttribute('href', href);
        };
        set('[data-map-field="company"]', p.data.company || p.name);
        set('[data-map-field="email"]', p.data.email, `mailto:${p.data.email}`);
        set('[data-map-field="phone"]', p.data.phone, `tel:${tel(p.data.phone)}`);
        set('[data-map-field="website"]', (p.data.website || '').replace(/^https?:\/\//, '').replace(/\/$/, ''), p.data.website);
        set('[data-map-field="address"]', (p.data.address || '').split(/\s*,\s*/).join('\n'));
        c.id = `map-card-${p.slug}-${Math.random().toString(36).slice(2, 6)}`;
        btn.setAttribute('aria-controls', c.id);
        cardHost.appendChild(c); p.card = c;
      }
    });

    const avoid = () => (section ? [...section.querySelectorAll('[data-map-avoid], .contact-map_panel')] : []);
    const rel = (r, base) => ({ left: r.left - base.left, top: r.top - base.top, right: r.right - base.left, bottom: r.bottom - base.top });
    function placeMarkers() {
      offices.forEach((p) => { p.btn.style.left = `${sx(p.lng).toFixed(1)}px`; p.btn.style.top = `${sy(p.lat).toFixed(1)}px`; });
    }
    let active = null;      // kantoor waar het vizier staat
    let open = null;        // kantoor met open adreskaart
    function placeCard(p) {
      const c = p.card; if (!c) return;
      if (inContactCards && compactMq.matches) { c.style.left = ''; c.style.top = ''; c.style.transformOrigin = ''; return; }
      const base = cardHost.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      const px = sx(p.lng) + wr.left - base.left, py = sy(p.lat) + wr.top - base.top;
      const w = c.offsetWidth, h = c.offsetHeight, W = base.width, H = base.height;
      const blocks = avoid().map((e) => rel(e.getBoundingClientRect(), base));
      const top0 = section && section.classList.contains('contact-map_wrap') ? 80 : EDGE; // nav op Contact
      const prefLeft = p === offices[0];
      const cands = [];
      for (const left of prefLeft ? [true, false] : [false, true]) for (const up of [false, true]) cands.push({ x: left ? px - GAP - w : px + GAP, y: up ? py - GAP - h : py + GAP });
      const fits = (q) => q.x >= EDGE && q.y >= top0 && q.x + w <= W - EDGE && q.y + h <= H - EDGE - 40
        && !blocks.some((b) => q.x < b.right + EDGE && q.x + w > b.left - EDGE && q.y < b.bottom + EDGE && q.y + h > b.top - EDGE);
      const q = { ...(cands.find(fits) || cands[0]) };
      const maxX = Math.min(W - EDGE, ...blocks.map((b) => b.left - EDGE)) - w;
      q.x = Math.max(EDGE, Math.min(q.x, maxX));
      q.y = Math.max(top0, Math.min(q.y, H - EDGE - 40 - h));
      c.style.left = `${Math.round(q.x)}px`; c.style.top = `${Math.round(q.y)}px`;
      c.style.transformOrigin = `${q.x + w / 2 < px ? '100%' : '0%'} ${q.y + h / 2 < py ? '100%' : '0%'}`;
    }
    // Namen vanuit een hoek van het kantoor; eerste hoek zonder botsing (ander kantoor, andere naam, open kaart, formulier,
    // rand), liefst ook niet over een vizierlijn.
    const hit = (a, b, m = 0) => a.left < b.right + m && a.right > b.left - m && a.top < b.bottom + m && a.bottom > b.top - m;
    const CORNERS = [[], ['is-left'], ['is-up'], ['is-left', 'is-up']];
    function placeLabels() {
      const wr = wrap.getBoundingClientRect();
      const taken = [];
      const box = (e) => { const o = e.offsetParent && e.offsetParent.getBoundingClientRect(); if (!o) return e.getBoundingClientRect(); const l = o.left + e.offsetLeft, t = o.top + e.offsetTop; return { left: l, top: t, right: l + e.offsetWidth, bottom: t + e.offsetHeight }; };
      const blocks = [...avoid().map((e) => e.getBoundingClientRect()), ...(open && open.card && !(inContactCards && compactMq.matches) ? [box(open.card)] : [])];
      const ax = active ? sx(active.lng) + wr.left : NaN, ay = active ? sy(active.lat) + wr.top : NaN;
      const view = { left: Math.max(wr.left, 0), top: Math.max(wr.top, 0), right: Math.min(wr.right, window.innerWidth), bottom: wr.bottom };
      offices.forEach((p) => {
        const others = offices.filter((q) => q !== p).map((q) => { const x = sx(q.lng) + wr.left, y = sy(q.lat) + wr.top; return { left: x - 8, right: x + 8, top: y - 8, bottom: y + 8 }; });
        const cost = (r) => 10 * ((r.left < view.left + 8 || r.right > view.right - 8 || r.top < view.top + 8 ? 1 : 0)
          + others.filter((o) => hit(r, o, 4)).length + taken.filter((t) => hit(r, t, 4)).length + blocks.filter((b) => hit(r, b, 4)).length)
          + (r.left < ax && r.right > ax ? 1 : 0) + (r.top < ay && r.bottom > ay ? 1 : 0);
        p.label.style.translate = '';
        let best = null;
        for (const c of CORNERS) {
          p.label.classList.remove('is-left', 'is-up'); p.label.classList.add(...c);
          const r = p.label.getBoundingClientRect(), k = cost(r);
          if (!best || k < best.k) best = { c, r, k };
          if (!k) break;
        }
        p.label.classList.remove('is-left', 'is-up'); p.label.classList.add(...best.c);
        // Past de naam in geen hoek binnen beeld (smal scherm), dan schuift hij opzij tot 16 px van de rand (2026-12-09).
        const PAD = 16; let dx = 0;
        if (best.r.right > view.right - PAD) dx = view.right - PAD - best.r.right;
        if (best.r.left + dx < view.left + PAD) dx = view.left + PAD - best.r.left;
        if (dx) p.label.style.translate = `${dx.toFixed(1)}px 0`;
        taken.push(p.label.getBoundingClientRect());
      });
    }
    function setActive(p) {
      offices.forEach((q) => { q.label.classList.toggle('is-active', q === p); q.g.classList.toggle('is-active', q === p); });
      active = p;
    }
    function setOpen(p) {
      offices.forEach((q) => {
        const on = q === p;
        q.btn.setAttribute('aria-expanded', String(on));
        if (q.card) q.card.classList.toggle('is-active', on);
      });
      open = p;
    }
    const moveTarget = (p) => { if (target) target.style.transform = `translate(${p.x}px, ${p.y}px)`; };

    // ---------- hoekteksten ----------
    function setCoords(lat, lng) { coordEls.forEach((e) => { e.textContent = readout(lat, lng); }); }
    if (timeEls.length) {
      const tick = () => timeEls.forEach((e) => { e.textContent = nlTime(); });
      tick(); window.setInterval(() => { if (!document.hidden && shown(wrap)) tick(); }, 1000);
    }
    // In een Story Slide: 1rem van de kaderlijn van Story Slides; op de telefoon gelijk met de tekst van de dia.
    function layoutMeta() {
      if (!metaBox) return;
      const frame = wrap.closest('.story-slides_wrap')?.querySelector('.story-slides_frame');
      if (!frame) return;
      const line = frame.querySelector('.story-slides_line');
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const inset = (parseFloat(getComputedStyle(frame).paddingLeft) || 0) + (line ? parseFloat(getComputedStyle(line).borderLeftWidth) || 0 : 0) + rem;
      let l = inset, r = inset;
      const contain = wrap.closest('.story-slide_wrap')?.querySelector('.story-slide_contain');
      if (phoneMq.matches && contain) {
        const wr = wrap.getBoundingClientRect(), c = contain.getBoundingClientRect(), cs = getComputedStyle(contain);
        l = c.left + (parseFloat(cs.paddingLeft) || 0) - wr.left;
        r = wr.right - c.right + (parseFloat(cs.paddingRight) || 0);
      }
      Object.assign(metaBox.style, { left: `${l}px`, right: `${r}px`, bottom: `${inset}px` });
    }

    // ---------- alles op zijn plek ----------
    function relayout() {
      if (!layout()) return;
      drawPoints(); drawRoutes(); drawGrid(); drawTarget(); drawLabels();
      if (active) moveTarget(active);
      placeMarkers(); layoutMeta();
      if (open) placeCard(open);
      placeLabels();
    }
    if (offices.length) {
      setActive(offices[0]); moveTarget(offices[0]); setCoords(offices[0].lat, offices[0].lng);
      if (flag('card')) setOpen(offices[0]);
    } else if (coordEls.length && places.length) setCoords(places[0].lat, places[0].lng);
    relayout();
    let rq = 0;
    const onResize = () => { cancelAnimationFrame(rq); rq = requestAnimationFrame(relayout); };
    if ('ResizeObserver' in window) new ResizeObserver(onResize).observe(wrap); else window.addEventListener('resize', onResize);
    compactMq.addEventListener('change', onResize);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(onResize);
    img.addEventListener('load', onResize);

    // ---------- interactie: kantoor kiezen ----------
    let busy = false, queued = null, autoTimer = 0;
    const anim = canAnimate();
    async function goTo(p, withCard) {
      if (busy) { queued = [p, withCard]; return; }
      busy = true;
      const from = active;
      if (open && open !== p && open.card) {
        const c = open.card;
        if (anim) await play(c, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0)', opacity: 0 }], { duration: 250, easing: EASE_IN }).finished.catch(() => {});
        c.style.transform = ''; c.style.opacity = '';
        setOpen(null);
      }
      if (from !== p) {
        from.label.classList.remove('is-active'); from.g.classList.remove('is-active');
        if (anim && target) {
          if (targetFrame) play(targetFrame, [{ transform: 'scale(1)' }, { transform: 'scale(0)' }], { duration: 250, easing: EASE });
          const mv = play(target, [{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform: `translate(${p.x}px, ${p.y}px)` }], { duration: MOVE_MS, delay: 150, easing: EASE });
          const t0 = performance.now() + 150;
          let raf = 0;
          const step = (now) => { const t = Math.min(1, Math.max(0, (now - t0) / MOVE_MS)), e = ease3(t); setCoords(from.lat + (p.lat - from.lat) * e, from.lng + (p.lng - from.lng) * e); if (t < 1) raf = requestAnimationFrame(step); };
          raf = requestAnimationFrame(step);
          await mv.finished.catch(() => {});
          cancelAnimationFrame(raf);
          if (targetFrame) play(targetFrame, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 450, easing: EASE });
        } else moveTarget(p);
        setCoords(p.lat, p.lng);
        setActive(p);
      }
      if (withCard && p.card && open !== p) {
        setOpen(p); placeCard(p);
        if (anim) play(p.card, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 450, easing: EASE });
      }
      placeLabels();
      busy = false;
      const q = queued; queued = null;
      if (q) goTo(...q);
    }
    function closeCard() {
      if (!open || !open.card) return;
      const c = open.card;
      const done = () => { c.style.transform = ''; c.style.opacity = ''; setOpen(null); placeLabels(); scheduleAuto(); };
      if (anim) play(c, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0)', opacity: 0 }], { duration: 250, easing: EASE_IN }).finished.then(done, done);
      else done();
    }
    const hover = (p, on) => { p.label.classList.toggle('is-hover', on && p !== active); p.g.classList.toggle('is-hover', on && p !== active); };
    offices.forEach((p) => {
      p.btn.addEventListener('click', () => { hover(p, false); window.clearTimeout(autoTimer); if (open === p) closeCard(); else goTo(p, true); });
      p.btn.addEventListener('pointerenter', () => hover(p, true));
      p.btn.addEventListener('pointerleave', () => hover(p, false));
      p.btn.addEventListener('focus', () => hover(p, true));
      p.btn.addEventListener('blur', () => hover(p, false));
    });
    // Adreskaart sluiten met Escape of een klik naast de kaart (niet op Contact, daar staat er altijd één open).
    const keepOpen = flag('card');
    if (!keepOpen) {
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { const b = open.btn; closeCard(); b.focus(); } });
      document.addEventListener('pointerdown', (e) => { if (open && !(open.card && open.card.contains(e.target)) && !offices.some((p) => p.btn.contains(e.target))) closeCard(); });
    }

    // ---------- opbouw en lussen ----------
    let visible = false, built = false;
    function scheduleAuto() { // vizier springt vanzelf van kantoor naar kantoor zolang er geen adreskaart open is
      window.clearTimeout(autoTimer);
      if (!anim || offices.length < 2) return;
      autoTimer = window.setTimeout(() => {
        if (!built || open || busy || !visible || document.hidden || !shown(wrap)) { scheduleAuto(); return; }
        const i = offices.indexOf(active);
        let n = 1;
        while (n < offices.length) { const q = offices[(i + n) % offices.length]; const x = sx(q.lng), y = sy(q.lat); if (x > geo.W * 0.06 && x < geo.W * 0.94 && y > geo.H * 0.06 && y < geo.H * 0.94) break; n += 1; }
        if (n < offices.length) goTo(offices[(i + n) % offices.length], false).then(scheduleAuto); else scheduleAuto();
      }, HOLD_MS);
    }
    const inView = (p) => { const x = sx(p.lng), y = sy(p.lat); return x > 0 && x < geo.W && y > 0 && y < geo.H; };
    function ring(p) {
      const z = sizes();
      const r = shapeEl(p.shape, p.type === 'office' ? p.s : p.s * Math.max(z.ring, 1), 'map-ring');
      p.g.insertBefore(r, p.g.firstChild);
      r.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(3.2)', opacity: 0 }], { duration: 1600, easing: EASE_OUT })
        .finished.then(() => r.remove(), () => r.remove());
      p.sq.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.9)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 1100, easing: EASE });
      if (p.frame && z.ring) p.frame.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 1100, easing: EASE });
    }
    let turn = 0, pulseTimer = 0;
    function pulse() {
      const pool = places.filter((p) => p !== active && inView(p) && !p.g.classList.contains('is-hover'));
      if (built && visible && !document.hidden && shown(wrap) && pool.length) {
        if (places.length > MANY) { const n = 1 + Math.floor(Math.random() * 3); for (let k = 0; k < n; k++) ring(pool[Math.floor(Math.random() * pool.length)]); }
        else ring(pool[turn++ % pool.length]);
      }
      pulseTimer = window.setTimeout(pulse, places.length > MANY ? 450 + Math.random() * 550 : (offices.length && !points.length ? 2400 : STEP_MS));
    }

    // Lichtvlek: rasterlijnen lichten wit op rond de muis (alleen bij een muis en met raster).
    let flareReady = () => {};
    if (finePointer.matches && lines.v.length + lines.h.length && anim) {
      const layer = svg.cloneNode(false);
      layer.setAttribute('class', 'map_svg map_flare');
      const fg = gGrid.cloneNode(true); fg.setAttribute('class', 'map-flare');
      layer.appendChild(fg); svg.after(layer);
      new MutationObserver(() => {
        layer.setAttribute('viewBox', svg.getAttribute('viewBox'));
        for (const k of ['left', 'top', 'width', 'height']) layer.style[k] = svg.style[k];
        const c = gGrid.cloneNode(true); c.setAttribute('class', 'map-flare');
        c.querySelectorAll('line').forEach((l) => l.removeAttribute('style'));
        layer.replaceChildren(c);
      })
        .observe(svg, { attributes: true, attributeFilter: ['viewBox', 'style'] });
      Object.assign(layer.style, { opacity: '0' });
      let raf = 0, mx = 0, my = 0, cx = 0, cy = 0, inside = false, ready = false, placed = false;
      const paint = () => {
        raf = 0;
        const r = wrap.getBoundingClientRect(), l = layer.getBoundingClientRect();
        const tx = mx - l.left, ty = my - l.top;
        const over = inside && mx >= r.left && my >= r.top && mx <= r.right && my <= r.bottom;
        if (!ready || !over) { layer.style.opacity = '0'; placed = false; return; }
        if (!placed) { cx = tx; cy = ty; placed = true; }
        cx += (tx - cx) * FLARE_FOLLOW; cy += (ty - cy) * FLARE_FOLLOW;
        const mask = `radial-gradient(circle ${FLARE_RADIUS} at ${cx}px ${cy}px, #000 0%, rgba(0, 0, 0, 0.5) 35%, transparent 100%)`;
        layer.style.maskImage = mask; layer.style.webkitMaskImage = mask; layer.style.opacity = '1';
        if (Math.abs(tx - cx) > 0.5 || Math.abs(ty - cy) > 0.5) raf = requestAnimationFrame(paint);
      };
      const host = section || wrap;
      host.addEventListener('pointermove', (e) => { if (e.pointerType && e.pointerType !== 'mouse') return; inside = true; mx = e.clientX; my = e.clientY; if (!raf) raf = requestAnimationFrame(paint); });
      host.addEventListener('pointerleave', () => { inside = false; placed = false; layer.style.opacity = '0'; });
      flareReady = () => { ready = true; };
    }

    const offLabels = offices.map((p) => p.label);
    const gridLabelEls = () => [...labelBox.children];
    if (!anim) {
      wrap.dataset.mapBuilt = 'true'; wrap.dataset.mapState = 'ready';
      offLabels.forEach((l) => { l.style.opacity = '1'; });
      return;
    }
    // Beginstand (in dezelfde stap als data-map-ready: de CSS verbergt tot dan alles wat opbouwt)
    lines.v.forEach((l) => { l.el.style.transform = 'scaleY(0)'; });
    lines.h.forEach((l) => { l.el.style.transform = 'scaleX(0)'; });
    places.forEach((p) => { p.sq.style.transform = 'scale(0)'; if (p.frame) p.frame.style.transform = 'scale(0)'; });
    routes.forEach((r) => { r.reveal.style.strokeDashoffset = '1'; });
    if (target) { target.querySelectorAll('.map-cross-v').forEach((l) => { l.style.transform = 'scaleY(0)'; }); target.querySelectorAll('.map-cross-h').forEach((l) => { l.style.transform = 'scaleX(0)'; }); targetFrame.style.transform = 'scale(0)'; }
    const metas = [metaBox, ...timeEls, ...coordEls].filter((e) => e && !(metaBox && metaBox.contains(e) && e !== metaBox));
    metas.forEach((m) => { m.style.opacity = '0'; });
    gridLabelEls().forEach((t) => { t.style.opacity = '0'; });
    if (open && open.card) open.card.style.transform = 'scale(0)';
    wrap.dataset.mapState = 'ready';

    async function build() {
      lines.v.forEach((l, i) => play(l.el, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 750, delay: i * 40, easing: EASE }));
      lines.h.forEach((l, i) => play(l.el, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 750, delay: 120 + i * 40, easing: EASE }));
      gridLabelEls().forEach((t, i) => play(t, [{ opacity: '0' }, { opacity: '1' }], { duration: 400, delay: 350 + i * 15, easing: 'linear' }));
      metas.forEach((m) => play(m, [{ opacity: '0' }, { opacity: '1' }], { duration: 500, delay: 600, easing: 'linear' }));
      const many = places.length > MANY;
      const order = many ? places.map((p) => [Math.random(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]) : places;
      order.forEach((p, i) => {
        play(p.sq, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 600, delay: 500 + i * (many ? 12 : 90), easing: EASE });
        if (p.frame) play(p.frame, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 600, delay: 600 + i * (many ? 12 : 90), easing: EASE });
      });
      offLabels.forEach((l, i) => play(l, [{ opacity: '0' }, { opacity: '1' }], { duration: 500, delay: 900 + i * 90, easing: 'linear' }));
      if (target) {
        target.querySelectorAll('.map-cross').forEach((l) => { const ax = l.classList.contains('map-cross-v') ? 'scaleY' : 'scaleX'; play(l, [{ transform: `${ax}(0)` }, { transform: `${ax}(1)` }], { duration: 900, delay: 900, easing: EASE }); });
        play(targetFrame, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 450, delay: 1350, easing: EASE });
      }
      const routeStart = 600 + places.length * (many ? 12 : 90) + 300;
      routes.forEach((r, i) => play(r.reveal, [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }], { duration: 1100, delay: routeStart + i * 110, easing: EASE }));
      if (open && open.card) play(open.card, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 750, delay: 1500, easing: EASE });
      await wait(Math.max(1100 + Math.max(lines.v.length, lines.h.length) * 40, routes.length ? routeStart + routes.length * 110 + 1100 : 0, 1500));
    }
    // Opbouw zodra de bovenkant 65 % van het scherm passeert (Contact staat bovenaan: dan meteen).
    const io = new IntersectionObserver(async (entries) => {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      await build();
      built = true; wrap.dataset.mapBuilt = 'true';
      flareReady();
      pulseTimer = window.setTimeout(pulse, 400);
      scheduleAuto();
    }, { rootMargin: '0px 0px -35% 0px' });
    io.observe(wrap);
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0.15 }).observe(wrap);
  }

  function init() { document.querySelectorAll('.map_wrap').forEach(setup); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
