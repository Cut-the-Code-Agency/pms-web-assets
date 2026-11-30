// Timeline: de blauwe lijn van de tijdlijn (About us "Timeline", Mineral # "Supply Chain").
// Gebruikt de GSAP (+ CustomEase) die Webflow laadt; laadt zelf niets. Zonder GSAP springt de lijn.
//
// Webflow-markup (component Timeline Item in de Lumos Slider, variant Timeline):
//   [data-timeline="root"]    de sectie
//   [data-timeline="item"]    één stap (slide)                   → class is-passed (kaartje over de linkerrand, desktop)
//   [data-timeline="point"]   jaartal / vierkantje op de lijn     → class is-reached
//   [data-timeline="card"]    het kaartje                         → class is-reached
//   [data-timeline="accent"]  hoekje bij het kaartje, titel       → class is-reached (samen met jaartal blauw)
//   [data-timeline="fill"]    het blauwe stuk lijn naar de volgende stap (transform)
//
// Desktop (≥ 992 px): voortgang p = actieve slide + inscroll-voortgang (0 → 1 terwijl de lijn zelf van
// 85 % naar 50 % van het scherm komt). Na een klik loopt het actieve deel in 750 ms naar de nieuwe slide.
// Lijnstuk k vult clamp(p − k, 0, 1); stap k is bereikt bij p ≥ k én k ≤ de actieve slide (bij laden dus
// alleen stap 1 blauw, ook al loopt de lijn al naar stap 2). Swiper krijgt ruimte achter de
// laatste slide, zodat elke stap links kan staan (en elk streepje een stap is). Die ruimte wordt opnieuw
// berekend bij elke maatwijziging: lettertype geladen, slides of slider van maat, smal → breed.
// is-passed (Webflow fadet het kaartje uit) hangt af van waar het kaartje nu staat, niet van de actieve
// slide: zodra de linkerkant van het kaartje (met hoekje) over de linkerrand van de slider gaat (daar knipt
// de clip-path van de Slider-variant), en pas weer weg als het er helemaal binnen staat. Elk frame tijdens
// slepen en tijdens Swipers overgang, zodat er links niets half afgesneden op volle sterkte staat.
// Mobiel: Swiper uit, stappen onder elkaar; de lijn vult mee met scrollen tot 60 % van het scherm.
// prefers-reduced-motion: geen tween; desktop direct tot de volgende stap, mobiel alles bereikt.
// Desktop: hover op jaartal/vierkantje of kaartje kleurt die stap al (jaartal, hoekje, titel); klik (of Enter/
// spatie op het jaartal/vierkantje, dat dan een knop is) maakt die stap direct de actieve slide (links) en de
// lijn loopt ernaartoe (ticket 1244r2tjf8m). Bij laden loopt de lijn één stap vóór (inscrollen); na de eerste
// bediening eindigt de lijn bij de actieve slide, ook bij pijlen en streepjes (v1.93.0, eindmeting 27-11).

(function () {
  const DESKTOP = window.matchMedia('(min-width: 992px)');
  const REDUCE = window.matchMedia('(prefers-reduced-motion: reduce)');
  const START = 0.85; // inscrollen begint als de baan hier is (fractie van de schermhoogte)
  const END = 0.5;    // en is klaar als de baan hier is
  const MOBILE_LINE = 0.6;

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function easeFor(gsap) {
    if (window.CustomEase) {
      gsap.registerPlugin(window.CustomEase);
      return window.CustomEase.create('pmsTimeline', '0.75,0,0.5,1');
    }
    return 'power2.inOut';
  }

  function setup(root) {
    const items = Array.from(root.querySelectorAll('[data-timeline="item"]'));
    // De Swiper van de Lumos Slider is de .swiper rond de stappen van deze tijdlijn.
    const swiperEl = items.length ? items[0].closest('.swiper') : null;
    if (!swiperEl) return;

    const parts = items.map((item) => {
      const card = item.querySelector('[data-timeline="card"]');
      // Wat uitfadet: het vak rond kaartje + hoekje (ouder van het kaartje); zijn linkerkant = de meest
      // linkse van het vak en zijn kinderen.
      const zone = card ? card.parentElement : null;
      return {
        item,
        points: item.querySelectorAll('[data-timeline="point"]'),
        accents: item.querySelectorAll('[data-timeline="accent"]'),
        card,
        reached: false,
        hover: false,
        edges: zone ? [zone].concat(Array.from(zone.children)) : [item],
        fill: item.querySelector('[data-timeline="fill"]'),
      };
    });
    // Inscrollen meten vanaf de lijn zelf (niet vanaf de bovenkant van de slider).
    const firstFill = parts.find((part) => part.fill);
    const lineEl = firstFill ? firstFill.fill.parentElement : swiperEl;
    const gsap = window.gsap;
    const ease = gsap ? easeFor(gsap) : null;
    // lead 1: de lijn loopt één stap vóór de actieve slide (inscrollen bij laden). Na de eerste bediening
    // (klik, toets, pijl, streepje, slepen) lead 0: de lijn eindigt bij de actieve slide = de stap links.
    // target = de slide waar Swiper staat (of heen gaat). Blauw is alleen tot en met die stap, ook als de lijn
    // bij laden al naar de volgende loopt: er is altijd maar één actieve stap (ticket 1244r2tjf8m, 30-11).
    const state = { active: 0, lead: 1, target: 0 };
    let swiper = null;
    let queued = false;
    let fitQueued = false;

    function mark(part, reached) {
      part.reached = reached;
      const on = reached || part.hover;
      part.points.forEach((p) => p.classList.toggle('is-reached', on));
      part.accents.forEach((a) => a.classList.toggle('is-reached', on));
      if (part.card) part.card.classList.toggle('is-reached', on);
    }

    // Gepasseerd = linkerkant van het kaartje meer dan 1 px voorbij de linkerrand van de slider. Loopt er een
    // overgang van Swiper (klik, streepje, loslaten na slepen), dan ook de kaartjes die aan het eind van die
    // overgang voorbij de rand staan: die faden al tijdens het wegschuiven, zoals vóór deze versie bij een klik.
    const leaving = parts.map(() => false);
    let moving = false; // Swiper-overgang loopt (niet slepen)

    function leftOf(part) {
      let left = Infinity;
      part.edges.forEach((el) => { left = Math.min(left, el.getBoundingClientRect().left); });
      return left;
    }

    function markPassed() {
      const on = !!swiper && swiper.enabled && DESKTOP.matches;
      const edge = on ? swiperEl.getBoundingClientRect().left - 1 : 0;
      const passed = parts.map((part, k) => on && ((moving && leaving[k]) || leftOf(part) < edge));
      parts.forEach((part, k) => part.item.classList.toggle('is-passed', passed[k]));
    }

    // Begin van een overgang: welke kaartjes staan straks (na de overgang) voorbij de rand?
    function onTransitionStart() {
      if (!moving || !swiper || !DESKTOP.matches) return;
      const m = getComputedStyle(swiper.wrapperEl).transform;
      const now = m && m !== 'none' ? new DOMMatrixReadOnly(m).m41 : 0;
      const shift = swiper.translate - now; // nog af te leggen (negatief = naar links)
      const edge = swiperEl.getBoundingClientRect().left - 1;
      parts.forEach((part, k) => { leaving[k] = shift < -1 && leftOf(part) + shift < edge; });
    }

    // Tijdens slepen en Swipers overgang (CSS-transition op de wrapper) elk frame opnieuw bepalen.
    let trackUntil = 0;
    let tracking = false;
    function trackFrame() {
      markPassed();
      if (performance.now() < trackUntil) requestAnimationFrame(trackFrame);
      else tracking = false;
    }
    function track(ms) {
      trackUntil = Math.max(trackUntil, performance.now() + ms);
      if (tracking) return;
      tracking = true;
      requestAnimationFrame(trackFrame);
    }

    function scrollIn() {
      const vh = window.innerHeight;
      const top = lineEl.getBoundingClientRect().top;
      return REDUCE.matches ? 1 : clamp((vh * START - top) / (vh * (START - END)), 0, 1);
    }
    // Eerste bediening: de voorsprong van de lijn opgaan in active, zodat de lijn niet terugspringt.
    function dropLead() {
      if (!state.lead) return;
      if (gsap) gsap.killTweensOf(state);
      state.active = clamp(state.active + state.lead * scrollIn(), 0, parts.length - 1);
      state.lead = 0;
    }

    function renderDesktop() {
      const p = clamp(state.active + state.lead * scrollIn(), 0, parts.length - 1);
      parts.forEach((part, k) => {
        if (part.fill) part.fill.style.transform = 'scaleX(' + clamp(p - k, 0, 1) + ')';
        mark(part, p >= k - 0.001 && k <= state.target + 0.001);
      });
    }

    function renderMobile() {
      const line = window.innerHeight * MOBILE_LINE;
      parts.forEach((part) => {
        if (REDUCE.matches) {
          if (part.fill) part.fill.style.transform = 'scaleY(1)';
          mark(part, true);
          return;
        }
        if (part.fill) {
          const r = part.fill.parentElement.getBoundingClientRect();
          part.fill.style.transform = 'scaleY(' + (r.height ? clamp((line - r.top) / r.height, 0, 1) : 0) + ')';
        }
        const point = Array.from(part.points).find((p) => p.offsetParent !== null) || part.item;
        mark(part, point.getBoundingClientRect().top < line);
      });
    }

    function render() {
      queued = false;
      if (DESKTOP.matches) renderDesktop();
      else renderMobile();
    }

    function queue() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(render);
    }

    // Ruimte achter de laatste slide: precies zoveel dat de laatste stap links kan staan.
    // Swiper maakt een streepje per stap zolang (virtualSize − breedte) gelijk is aan de positie van de
    // laatste slide (+ 0,5 px marge tegen afrondfouten; een extra snap komt pas bij > 1 px verschil).
    function fitSwiper() {
      fitQueued = false;
      if (!swiper || swiper.destroyed) return;
      if (DESKTOP.matches) {
        const index = swiper.enabled ? swiper.activeIndex : 0;
        if (!swiper.enabled) swiper.enable();
        swiper.updateSize();
        swiper.updateSlides(); // verse maten, nog zonder te verschuiven
        const grid = swiper.slidesGrid;
        const last = grid[grid.length - 1] || 0;
        const current = Number(swiper.params.slidesOffsetAfter) || 0;
        const after = Math.max(0, current + last + 0.5 - (swiper.virtualSize - swiper.size));
        if (Math.abs(after - current) > 0.1) swiper.params.slidesOffsetAfter = after;
        swiper.update();
        const keep = Math.min(index, swiper.slides.length - 1);
        if (swiper.activeIndex !== keep) swiper.slideTo(keep, 0, false, true);
        if (swiper.pagination && swiper.pagination.el) {
          swiper.pagination.render();
          swiper.pagination.update();
        }
      } else if (swiper.enabled) {
        swiper.slideTo(0, 0);
        swiper.disable();
        swiper.wrapperEl.style.transform = '';
      }
      if (!gsap || !gsap.isTweening(state)) state.active = DESKTOP.matches ? swiper.activeIndex : 0;
      state.target = DESKTOP.matches ? swiper.activeIndex : 0;
      if (bound) setA11y();
      if (!DESKTOP.matches) parts.forEach((part) => { part.hover = false; });
      markPassed();
      queue();
    }

    function queueFit() {
      if (fitQueued) return;
      fitQueued = true;
      requestAnimationFrame(fitSwiper);
    }

    function onSlide() {
      const to = swiper.activeIndex;
      state.target = to;
      if (DESKTOP.matches) dropLead();
      markPassed();
      if (gsap && !REDUCE.matches) {
        gsap.to(state, { active: to, duration: 0.75, ease, overwrite: true, onUpdate: queue });
      } else {
        state.active = to;
        queue();
      }
    }

    function attach(sw) {
      swiper = sw;
      swiper.on('slideChange', onSlide);
      swiper.on('setTransition', (sw, duration) => {
        moving = (Number(duration) || 0) > 0;
        track((Number(duration) || 0) + 80);
      });
      swiper.on('setTranslate', () => { onTransitionStart(); markPassed(); track(80); });
      swiper.on('transitionEnd', () => { moving = false; markPassed(); });
      swiper.on('resize', queueFit); // Swipers eigen herberekening (gebruikt anders een oude ruimte)
      if (window.ResizeObserver) {
        // Slides worden breder als het lettertype binnen is; de slider bij smal → breed.
        const ro = new ResizeObserver(queueFit);
        ro.observe(swiperEl);
        items.forEach((item) => ro.observe(item));
      }
      if (document.fonts) {
        document.fonts.ready.then(queueFit);
        document.fonts.addEventListener('loadingdone', queueFit);
      }
      fitSwiper();
      bindSteps();
    }

    // Klik/hover/toetsenbord op de stappen (alleen desktop, als Swiper aan staat).
    function interactive() { return !!swiper && swiper.enabled && DESKTOP.matches; }
    function goTo(k) {
      if (!interactive()) return;
      // Direct naar de aangeklikte stap: die slide wordt actief (links) en de lijn eindigt erbij (lead 0).
      dropLead();
      const item = parts[k].item;
      const real = item.getAttribute('data-swiper-slide-index');
      if (swiper.params.loop && real !== null) {
        if (swiper.realIndex !== Number(real)) swiper.slideToLoop(Number(real));
        else onSlide();
        return;
      }
      let target = swiper.slides.indexOf ? swiper.slides.indexOf(item) : Array.prototype.indexOf.call(swiper.slides, item);
      if (target < 0) target = k;
      target = Math.max(0, Math.min(target, swiper.slides.length - 1));
      if (target !== swiper.activeIndex) swiper.slideTo(target);
      else onSlide(); // al actief: alleen de lijn erheen (bv. na laden, waar de lijn één stap vóór liep)
    }
    function labelFor(part) {
      const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      const year = Array.from(part.points).filter((p) => p.offsetParent !== null).map(t).find(Boolean) || '';
      const title = part.accents.length ? t(Array.from(part.accents).find((a) => a.textContent.trim())) : '';
      return [year, title].filter(Boolean).join(': ');
    }
    function keyTarget(part) {
      // Zichtbare stip (jaartal in About, vierkantje in Supply Chain) wordt de knop.
      return Array.from(part.points).find((p) => p.offsetParent !== null) || null;
    }
    function setA11y() {
      const on = interactive();
      parts.forEach((part) => {
        part.points.forEach((p) => {
          const target = on && p === keyTarget(part);
          if (target) {
            p.setAttribute('role', 'button');
            p.setAttribute('tabindex', '0');
            p.setAttribute('aria-label', labelFor(part));
          } else {
            p.removeAttribute('role');
            p.removeAttribute('tabindex');
            p.removeAttribute('aria-label');
          }
        });
      });
    }
    let bound = false;
    function bindSteps() {
      if (bound) return;
      bound = true;
      parts.forEach((part, k) => {
        const hotspots = Array.from(part.points).concat(part.card ? [part.card] : []);
        const setHover = (v) => { part.hover = v && interactive(); mark(part, part.reached); };
        hotspots.forEach((el) => {
          el.addEventListener('mouseenter', () => setHover(true));
          el.addEventListener('mouseleave', () => setHover(false));
          el.addEventListener('click', () => { if (swiper.allowClick !== false) goTo(k); });
        });
        part.points.forEach((p) => p.addEventListener('keydown', (e) => {
          if (!interactive() || p.getAttribute('role') !== 'button') return;
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); goTo(k); }
        }));
        part.points.forEach((p) => {
          p.addEventListener('focus', () => { if (p.matches(':focus-visible')) setHover(true); });
          p.addEventListener('blur', () => setHover(false));
        });
      });
      setA11y();
    }

    // Het Lumos-script maakt de Swiper bij DOMContentLoaded; wacht tot hij er is.
    let tries = 0;
    (function wait() {
      if (swiperEl.swiper) return attach(swiperEl.swiper);
      if (++tries < 120) requestAnimationFrame(wait);
      else queue(); // geen Swiper: alleen de scroll-weergave
    })();

    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', () => { queueFit(); queue(); });
    DESKTOP.addEventListener('change', queueFit);
    window.addEventListener('load', queueFit);
    queue();
  }

  function init() {
    document.querySelectorAll('[data-timeline="root"]').forEach(setup);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
