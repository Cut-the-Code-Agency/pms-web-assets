// Quote Slider (Contact): de offerte hoort bij het mineraal dat in de slider in beeld is, of bij de mineralen die
// de bezoeker met "Add to quote" heeft gekozen (meerdere mineralen in één aanvraag, geen mandje; ticket 1244r2tjfv0).
// Markup (Webflow-component Quote Slider):
//   [data-quote-title="Request a quote for"]   kop; wordt "Request a quote for <mineraal>" of "… for <a>, <b> and <c>"
//                                               (ook als aria-label, bij elke wissel bijgewerkt). Vanaf 992 px staat
//                                               de naam op een eigen regel en is de kop minstens zo hoog als de
//                                               hoogste naam (formulier verspringt niet); ≤ 991 groeit of krimpt de
//                                               kop zacht mee met de naam (300 ms), de kaart schuift mee.
//   [data-quote-form-title="Request a quote for"] kleine herhaling boven het formulier (≤ 991): prefix + naam in
//                                               een span.quote-slider_form_name; wisselt met een korte fade.
//   [data-quote-slider]                         kaart met de Lumos Slider (Swiper) en Mineral Slides
//     .mineral-slide_wrap[data-name][data-slug] één mineraal (Name / Slug uit het CMS; graad uit de kaart)
//     [data-quote-link] a                       "View product" → /products/<slug>
//     [data-quote-add][hidden] button           "Add to quote": zet het mineraal in beeld aan/uit (aria-pressed),
//                                               gekozen = "Added ✓". Zonder script verborgen.
//     [data-quote-count] p                      teller "01 ╱ 17" (span.quote-slider_count_current · slash · sr-only "of" ·
//                                               span.quote-slider_count_total); het script zet hem met de knoppen
//                                               ([data-quote-link]) in de bedieningsrij naast de pijlen (ticket 1244r2th54p)
//   [data-quote-picks][hidden]                  boven het formulier: ul met één sjabloon-li [data-quote-pick]
//     [data-quote-pick-name] · button[data-quote-pick-remove]   per gekozen mineraal een label met kruisje
//   input[data-quote-product]                   verborgen veld "Product": "Naam (graad); Naam (graad)"
//   input[data-quote-grade]                     verborgen veld "Grade": de graden in dezelfde volgorde
// Niets gekozen → het mineraal in beeld (zoals voorheen). Teksten per taal (html lang): Engels, Nederlands.
// Naam en graad in de kaart (.mineral-slide_name): dit script laat ze letter voor letter komen en gaan, eerst de naam,
// dan de graad (ticket 1244r2th54k); alleen de dia in beeld toont ze (ticket 1244r2th5ex). slide-title.js slaat ze over.
// Zonder data-name valt het script terug op titel + graad uit de kaart. Zonder script: kop
// "Request a quote for our minerals", knop naar /products, geen "Add to quote", Product leeg.
// Kaderlijn: stenen schuiven tot de lijn en eronder door; de lijn licht op over een donkere steen (zie edge()).

(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const wide = window.matchMedia('(min-width: 992px)');
  const lang = (document.documentElement.lang || 'en').toLowerCase().split('-')[0];
  const TEXT = {
    en: {
      prefix: 'Request a quote for', add: 'Add to quote', added: 'Added ✓', and: 'and', list: 'Selected minerals',
      of: 'of', addLabel: (n) => `Add ${n} to quote`, remove: (n) => `Remove ${n}`, view: (n) => `View product: ${n}`,
    },
    nl: {
      prefix: 'Vraag een offerte aan voor', add: 'Toevoegen aan offerte', added: 'Toegevoegd ✓', and: 'en', list: 'Gekozen mineralen',
      of: 'van', addLabel: (n) => `${n} toevoegen aan offerte`, remove: (n) => `${n} verwijderen`, view: (n) => `Bekijk product: ${n}`,
    },
  };
  const T = TEXT[lang] || TEXT.en;
  // Kop: op desktop de naam op een eigen regel, kleiner gewoon erachter.
  const head = (prefix, ...name) => (wide.matches ? [prefix, document.createElement('br'), ...name] : [`${prefix} `, ...name]);
  // "a", "a and b", "a, b and c"
  const join = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${T.and} ${names[names.length - 1]}`);

  function nameOf(slide) {
    if (!slide) return '';
    const n = slide.getAttribute('data-name');
    if (n) return n.trim();
    const title = slide.querySelector('.mineral-slide_name h3, .mineral-slide_name h2');
    const grade = slide.querySelector('.mineral-slide_name > :not(h2):not(h3)');
    return [title && title.textContent.trim(), grade && grade.textContent.trim()].filter(Boolean).join(' ');
  }
  function gradeOf(slide) {
    const g = slide && slide.querySelector('.mineral-slide_name > :not(h2):not(h3)');
    return g ? g.textContent.replace(/\s+/g, ' ').trim() : '';
  }
  function mineralOf(slide) {
    if (!slide) return null;
    const name = nameOf(slide);
    if (!name) return null;
    return { key: slide.getAttribute('data-slug') || name, name, grade: gradeOf(slide), slug: slide.getAttribute('data-slug') || '' };
  }

  function setup(section) {
    const card = section.querySelector('[data-quote-slider]');
    const title = section.querySelector('[data-quote-title]');
    const input = section.querySelector('input[data-quote-product]');
    const gradeInput = section.querySelector('input[data-quote-grade]');
    const link = section.querySelector('[data-quote-link] a');
    const formTitle = section.querySelector('[data-quote-form-title]');
    const addWrap = section.querySelector('[data-quote-add]');
    const addBtn = addWrap && addWrap.querySelector('button, a');
    const addText = addWrap && addWrap.querySelector('.button_main_text');
    const picksWrap = section.querySelector('[data-quote-picks]');
    const picksList = picksWrap && picksWrap.querySelector('ul, ol');
    const template = picksWrap && picksWrap.querySelector('[data-quote-pick]');
    const swiperEl = card && card.querySelector('.swiper');
    if (!card || !swiperEl) return;
    const prefix = TEXT[lang] ? T.prefix : (title && title.getAttribute('data-quote-title')) || T.prefix;
    const formPrefix = TEXT[lang] ? T.prefix : (formTitle && formTitle.getAttribute('data-quote-form-title')) || prefix;
    // Gegevens per dia vastleggen vóór de naam en graad in letters gesplitst worden (daarna is textContent dubbel).
    const wraps = [...card.querySelectorAll('.mineral-slide_wrap')];
    const info = new Map(wraps.map((w) => [w, mineralOf(w)]));
    const mineral = (w) => (info.has(w) ? info.get(w) : mineralOf(w));
    let last = ''; // tekst achter de prefix in de kop (naam in beeld of de gekozen namen)
    let current = null; // mineraal in beeld
    const picks = []; // gekozen mineralen, in volgorde van kiezen
    const isPicked = (m) => !!m && picks.some((p) => p.key === m.key);

    // Naam van de kop voor schermlezers: altijd "Request a quote for <naam>" met spatie. Webflow's letter-splitsing
    // (inlaadanimatie) zet eenmalig een aria-label uit de tekst, zonder spatie bij de <br> en daarna nooit meer;
    // het script zet hem bij elke wissel en zet hem terug als iets anders hem overschrijft.
    const label = () => (title && last ? `${prefix} ${last}` : '');
    const setLabel = () => { const l = label(); if (l && title.getAttribute('aria-label') !== l) title.setAttribute('aria-label', l); };
    if (title && 'MutationObserver' in window) new MutationObserver(setLabel).observe(title, { attributes: true, attributeFilter: ['aria-label'] });

    // Verborgen velden: alle gekozen mineralen met hun graad; niets gekozen = het mineraal in beeld.
    function fillFields() {
      const list = picks.length ? picks : current ? [current] : [];
      if (input) input.value = list.map((m) => (m.grade ? `${m.name} (${m.grade})` : m.name)).join('; ');
      if (gradeInput) gradeInput.value = list.map((m) => m.grade).filter(Boolean).join('; ');
    }

    // Kop en kleine herhaling volgen de keuze; zonder keuze het mineraal in beeld.
    function showTitle() {
      const text = picks.length ? join(picks.map((m) => m.name)) : current ? current.name : '';
      if (!text || text === last) return;
      last = text;
      setFormTitle(text);
      if (!title) return;
      setLabel();
      if (reduce.matches || !('animate' in title)) { title.replaceChildren(...head(prefix, text)); return; }
      swap(text);
    }

    // "Add to quote": staat aan als het mineraal in beeld gekozen is.
    function syncAdd() {
      if (!addBtn || !current) return;
      const on = isPicked(current);
      addBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      addBtn.setAttribute('aria-label', T.addLabel(current.name));
      if (addText) addText.textContent = on ? T.added : T.add;
    }

    // Labels boven het formulier, met een kruisje om weg te halen.
    function renderPicks(focusIndex) {
      if (!picksWrap || !picksList || !template) return;
      picksList.replaceChildren(...picks.map((m) => {
        const li = template.cloneNode(true);
        li.removeAttribute('hidden');
        const n = li.querySelector('[data-quote-pick-name]');
        if (n) n.textContent = m.name;
        const x = li.querySelector('[data-quote-pick-remove]');
        if (x) {
          x.setAttribute('type', 'button');
          x.setAttribute('aria-label', T.remove(m.name));
          x.addEventListener('click', () => toggle(m, true));
        }
        return li;
      }));
      picksWrap.hidden = !picks.length;
      if (focusIndex == null) return;
      const buttons = picksList.querySelectorAll('[data-quote-pick-remove]');
      const next = buttons[Math.min(focusIndex, buttons.length - 1)];
      if (next) next.focus();
      else if (addBtn) addBtn.focus();
    }

    function toggle(m, fromLabel) {
      if (!m) return;
      const i = picks.findIndex((p) => p.key === m.key);
      if (i > -1) picks.splice(i, 1); else picks.push(m);
      renderPicks(fromLabel ? i : null);
      syncAdd();
      fillFields();
      showTitle();
    }

    function update(swiper) {
      const slide = swiper.slides[swiper.activeIndex];
      const wrap = slide && (slide.matches('.mineral-slide_wrap') ? slide : slide.querySelector('.mineral-slide_wrap'));
      const m = mineral(wrap);
      cardTo(wrap);
      if (link) {
        link.setAttribute('href', m && m.slug ? `/products/${m.slug}` : '/products');
        if (m) link.setAttribute('aria-label', T.view(m.name));
      }
      if (!m) return;
      current = m;
      syncAdd();
      fillFields();
      showTitle();
    }

    // Wissel van tekst: de letters van de oude naam gaan omhoog uit hun masker, die van de nieuwe
    // komen er letter voor letter in (zoals de titels in de slider op Home: 750 ms, 0.75,0,0.5,1, 25 ms;
    // bij een lange rij gekozen mineralen sneller na elkaar, samen hooguit ~0,6 s vertraging).
    // "Request a quote for" blijft staan. Schermlezers lezen de naam uit een sr-only kopie.
    const IN = 'cubic-bezier(0.75, 0, 0.5, 1)', OUT = 'cubic-bezier(0.5, 0, 0.75, 1)';
    let run = 0;

    // Kleine herhaling boven het formulier (≤ 991 zichtbaar, CSS): "Request a quote for <naam>".
    function formTitleContent(name) {
      const span = document.createElement('span');
      span.className = 'quote-slider_form_name';
      span.textContent = name;
      return [`${formPrefix} `, span];
    }
    let formRun = 0;
    async function setFormTitle(name) {
      if (!formTitle) return;
      if (reduce.matches || !('animate' in formTitle) || !formTitle.textContent.trim()) { formTitle.replaceChildren(...formTitleContent(name)); return; }
      const me = ++formRun;
      const out = formTitle.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: OUT, fill: 'forwards' });
      await out.finished.catch(() => {});
      if (me !== formRun) return;
      formTitle.replaceChildren(...formTitleContent(name));
      out.cancel(); // anders blijft de vulling (opacity 0) van de uitfade staan na de infade
      formTitle.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' });
    }

    // ≤ 991: de kop is zo hoog als de naam; bij een wissel loopt de hoogte in 300 ms naar de nieuwe stand
    // (zelfde duur als de letters die weggaan), zodat de kaart eronder niet springt maar meeschuift.
    function growTo(from) {
      if (wide.matches || reduce.matches) return;
      title.style.height = '';
      const to = title.offsetHeight;
      if (Math.abs(to - from) < 1) return;
      title.style.height = `${from}px`;
      title.style.overflow = 'hidden';
      void title.offsetHeight;
      title.style.transition = `height 300ms ${OUT}`;
      title.style.height = `${to}px`;
      const done = (e) => { if (e && e.target !== title) return; title.style.height = ''; title.style.overflow = ''; title.style.transition = ''; title.removeEventListener('transitionend', done); };
      title.addEventListener('transitionend', done);
      setTimeout(done, 400);
    }
    function letters(name) {
      const wrap = document.createElement('span');
      wrap.setAttribute('aria-hidden', 'true');
      name.split(' ').forEach((word, i) => {
        if (i) wrap.append(' ');
        const w = document.createElement('span');
        w.style.cssText = 'display:inline-block;white-space:nowrap';
        for (const ch of word) {
          const mask = document.createElement('span');
          mask.style.cssText = 'display:inline-block;overflow:hidden;vertical-align:top;padding-bottom:0.12em;margin-bottom:-0.12em';
          const c = document.createElement('span');
          c.style.cssText = 'display:inline-block';
          c.setAttribute('data-quote-char', '');
          c.textContent = ch;
          mask.append(c);
          w.append(mask);
        }
        wrap.append(w);
      });
      return wrap;
    }
    async function swap(name) {
      const me = ++run;
      const old = [...title.querySelectorAll('[data-quote-char]')];
      if (old.length) {
        const step = Math.min(10, 300 / old.length);
        await Promise.all(old.map((c, i) => c.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-110%)' }],
          { duration: 300, delay: i * step, easing: OUT, fill: 'forwards' }).finished.catch(() => {})));
        if (me !== run) return;
      }
      const sr = document.createElement('span');
      sr.className = 'u-sr-only';
      sr.textContent = name;
      const vis = letters(name);
      vis.setAttribute('data-quote-name', '');
      const before = title.offsetHeight;
      title.replaceChildren(...head(prefix, sr, vis));
      growTo(before);
      const chars = [...vis.querySelectorAll('[data-quote-char]')];
      const step = Math.min(25, 600 / chars.length);
      chars.forEach((c, i) => c.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }],
        { duration: 750, delay: i * step, easing: IN, fill: 'backwards' }));
    }

    // Naam en graad in de kaart (ticket 1244r2th54k): bij een wissel komt eerst de naam letter voor letter omhoog in
    // zijn masker (zoals de kop: 750 ms, 0.75,0,0.5,1, 25 ms na elkaar), de graad pas daarna (450 ms later). Bij weggaan
    // gaan ze omhoog uit het masker (naam 300 ms, 10 ms na elkaar; graad 200 ms in één keer, snel vertrekkend), de graad dus eerder dan de naam: er is nooit alleen
    // een graad te zien. Alleen de dia in beeld toont naam en graad (ticket 1244r2th5ex): tijdens slepen en schuiven
    // staan er geen twee namen naast elkaar (op mobiel liepen ze zonder tussenruimte in elkaar over); de nieuwe komt
    // als hij de actieve dia is (knop: meteen, slepen: bij loslaten). Bij laden dezelfde volgorde, als de kaart in beeld
    // komt (trigger zoals de IX3-inlaadanimatie van de kaart: bovenkant op 85 %, letters 0,1 s). Een onderbroken
    // beweging gaat vanaf de plek waar de letters staan verder (snel klikken). slide-title.js slaat deze namen over
    // (--slide-split: off). Minder beweging: niets gesplitst, de slider wisselt direct (speed 0).
    const animated = !reduce.matches && 'animate' in card && 'DOMMatrixReadOnly' in window;
    const parts = new Map(); // dia → { name: [letters], grade: [letters] }
    const DOWN = 'translateY(110%)', UP = 'translateY(-110%)', REST = 'translateY(0)';
    if (animated) wraps.forEach((w) => {
      const box = w.querySelector('.mineral-slide_name');
      if (!box) return;
      box.style.setProperty('--slide-split', 'off');
      const split = (el) => {
        const text = el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
        if (!text) return [];
        const sr = document.createElement('span');
        sr.className = 'u-sr-only';
        sr.textContent = text;
        const vis = letters(text);
        el.replaceChildren(sr, vis);
        return [...vis.querySelectorAll('[data-quote-char]')];
      };
      const name = split(box.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4'));
      const grade = split(box.querySelector(':scope > :not(h1):not(h2):not(h3):not(h4)'));
      [...name, ...grade].forEach((c) => { c.style.transform = DOWN; });
      parts.set(w, { name, grade });
    });
    // Letters naar een stand, vanaf waar ze nu staan (snel klikken: geen sprongen). Binnenkomen: letters die boven het
    // masker staan beginnen opnieuw eronder, zodat ze altijd van onder naar boven komen. Weggaan: letters die nog onder
    // de rustplek staan (nog niet of half binnen) zakken terug in plaats van omhoog door het beeld te schieten.
    function move(chars, to, opts) {
      const from = chars.map((c) => getComputedStyle(c).transform);
      chars.forEach((c, i) => {
        let f = from[i] === 'none' ? REST : from[i];
        const y = new DOMMatrixReadOnly(f).m42;
        let t = to;
        if (to === REST && y < 0) f = DOWN;
        if (to === UP && y > 0.5) t = DOWN;
        c.getAnimations().forEach((a) => a.cancel());
        c.style.transform = t;
        c.animate([{ transform: f }, { transform: t }], { duration: opts.duration, easing: opts.easing, delay: opts.delay + i * opts.step, fill: 'backwards' });
      });
    }
    const step = (n, ms, total) => Math.min(ms, total / Math.max(1, n));
    function showCard(w, delay) {
      const p = parts.get(w);
      if (!p) return;
      move(p.name, REST, { duration: 750, easing: IN, delay, step: step(p.name.length, 25, 600) });
      move(p.grade, REST, { duration: 750, easing: IN, delay: delay + 450, step: step(p.grade.length, 15, 300) });
    }
    function hideCard(w) {
      const p = parts.get(w);
      if (!p) return;
      // De graad gaat als geheel en sneller (200 ms, snel vertrekkend, alle letters tegelijk): zo is hij altijd eerder
      // weg dan de naam, ook bij een korte naam met een lange graad (Pyrite) die bij het wegschuiven na slepen verder
      // naar rechts uitsteekt dan de naam.
      move(p.grade, UP, { duration: 200, easing: 'cubic-bezier(0.25, 1, 0.5, 1)', delay: 0, step: 0 });
      move(p.name, UP, { duration: 300, easing: OUT, delay: 0, step: step(p.name.length, 10, 300) });
    }
    let shownWrap = null;
    let revealed = !animated;
    const activeWrap = () => {
      const sw = swiperEl.swiper;
      const s = sw && sw.slides[sw.activeIndex];
      return (s && (s.matches('.mineral-slide_wrap') ? s : s.querySelector('.mineral-slide_wrap'))) || wraps[0];
    };
    function cardTo(w) {
      if (!revealed || w === shownWrap) return;
      if (shownWrap) hideCard(shownWrap);
      shownWrap = w;
      if (w) showCard(w, 0);
    }
    if (animated && parts.size) {
      const reveal = () => {
        if (revealed) return;
        revealed = true;
        shownWrap = activeWrap();
        showCard(shownWrap, 100);
      };
      // Wachten tot IX3 draait (de embed verbergt de kaart tot html.w-mod-ix3), vangnet 4 s zoals de embed.
      const whenIx3 = () => {
        const html = document.documentElement;
        if (html.classList.contains('w-mod-ix3')) { reveal(); return; }
        const mo = new MutationObserver(() => { if (html.classList.contains('w-mod-ix3')) { mo.disconnect(); reveal(); } });
        mo.observe(html, { attributes: true, attributeFilter: ['class'] });
        window.setTimeout(() => { mo.disconnect(); reveal(); }, 4000);
      };
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          io.disconnect();
          whenIx3();
        }, { rootMargin: '0px 0px -15% 0px' });
        io.observe(card);
      } else whenIx3();
    }

    // Labels en knop klaarzetten (alleen met script zichtbaar).
    if (template) template.remove();
    if (picksList) picksList.setAttribute('aria-label', T.list);
    if (addWrap && addBtn) {
      addWrap.hidden = false;
      if (addBtn.tagName === 'BUTTON') addBtn.setAttribute('type', 'button');
      addBtn.addEventListener('click', (e) => { e.preventDefault(); toggle(current); });
    }

    // Meteen (vóór Webflow de titel in letters splitst voor de inlaadanimatie) de kop zetten op het
    // eerste mineraal; daarna volgt hij de slider.
    const first = mineral(wraps[0]);
    if (first) {
      current = first;
      last = first.name;
      if (title) title.replaceChildren(...head(prefix, first.name));
      if (formTitle) formTitle.replaceChildren(...formTitleContent(first.name));
      fillFields();
      syncAdd();
      if (link && first.slug) link.setAttribute('href', `/products/${first.slug}`);
      if (title) setLabel();
    }

    // Desktop: kophoogte minstens die van de hoogste losse naam, zodat het formulier niet verspringt bij korte en
    // lange namen (meerdere gekozen mineralen mogen de kop hoger maken). ≤ 991 geen vaste hoogte vanuit het script.
    if (title) {
      const names = [...new Set(wraps.map((w) => (mineral(w) || {}).name).filter(Boolean))];
      const fit = () => {
        if (!wide.matches) { title.style.minHeight = ''; return; }
        const probe = title.cloneNode(false);
        probe.removeAttribute('aria-live');
        probe.removeAttribute('aria-label');
        probe.setAttribute('aria-hidden', 'true');
        Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', minHeight: '0', width: `${title.clientWidth}px`, left: '0', top: '0' });
        title.parentNode.append(probe);
        let h = 0;
        for (const n of names) { probe.replaceChildren(prefix, document.createElement('br'), n); h = Math.max(h, probe.offsetHeight); }
        probe.remove();
        if (h) title.style.minHeight = `${Math.ceil(h)}px`;
      };
      fit();
      if (document.fonts) document.fonts.ready.then(fit);
      wide.addEventListener('change', () => {
        // Breedte wisselt over 992 px: kop opnieuw opbouwen in de juiste vorm (zonder animatie).
        if (last) title.replaceChildren(...head(prefix, last));
        fit();
      });
      let w = title.clientWidth;
      if ('ResizeObserver' in window) new ResizeObserver(() => { if (title.clientWidth !== w) { w = title.clientWidth; fit(); } }).observe(title);
    }

    // Teller "01 ╱ 17" in plaats van de streepjes, en teller + knoppen in de bedieningsrij naast de pijlen
    // (ticket 1244r2th54p). Past de rij niet, dan gaan de knoppen in de CSS naar een eigen regel (flex-wrap).
    function placeControls(swiper) {
      const controls = card.querySelector('.slider_controls');
      if (!controls) return;
      const count = section.querySelector('[data-quote-count]');
      if (count) {
        const pad = (n) => String(n).padStart(2, '0');
        const cur = count.querySelector('.quote-slider_count_current');
        const tot = count.querySelector('.quote-slider_count_total');
        const of = count.querySelector('[data-quote-count-of]');
        if (of) of.textContent = ` ${T.of} `;
        if (tot) tot.textContent = pad(wraps.length || swiper.slides.length);
        const set = () => { if (cur) cur.textContent = pad((swiper.realIndex ?? swiper.activeIndex) + 1); };
        set();
        swiper.on('slideChange', set);
        controls.append(count); // CSS toont de teller alleen in de bedieningsrij (Webflow publiceert geen hidden)
      }
      const actions = section.querySelector('[data-quote-link]');
      if (actions && card.contains(actions)) controls.append(actions);
    }

    // De Lumos Slider maakt Swiper aan na het laden; wacht tot hij er is.
    let tries = 0;
    (function wait() {
      const swiper = swiperEl.swiper;
      if (swiper) {
        if (reduce.matches) swiper.params.speed = 0; // minder beweging: direct wisselen
        update(swiper);
        swiper.on('slideChange', () => update(swiper));
        placeControls(swiper);
        // 15 streepjes zijn 15 tabstops vóór "View product"; pijlen en pijltoetsen blijven de bediening.
        const quiet = () => card.querySelectorAll('.slider_bullet_item').forEach((el) => el.setAttribute('tabindex', '-1'));
        quiet();
        swiper.on('paginationRender', quiet);
        swiper.on('paginationUpdate', quiet);
        return;
      }
      if (tries++ < 100) window.setTimeout(wait, 100);
    })();
  }

  // Kaderlijn (ticket 1244r2tkyau, Rick): de stenen schuiven tot de kaderlijn van de kaart en verdwijnen erachter
  // (CSS in de embed: kaart clip-path inset(0), .swiper overflow visible). De lijn ligt over de steen en wordt licht
  // (--swatch--light-150) waar een donker deel van een steen eronder ligt, zoals de lijnen op Home (stone-parallax.js).
  // Getekend op een canvas.quote-slider_edge over de rand van de kaart; alleen opnieuw als de slider verschuift.
  const LUM_DARK = 0.16, LUM_LIGHT = 0.26; // gelijk aan stone-parallax.js (Home)
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const masks = new Map();
  function darkMask(img, onReady) {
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
        const s = Math.min(1, 480 / Math.max(copy.naturalWidth, copy.naturalHeight));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(copy.naturalWidth * s));
        cv.height = Math.max(1, Math.round(copy.naturalHeight * s));
        const c = cv.getContext('2d', { willReadFrequently: true });
        c.drawImage(copy, 0, 0, cv.width, cv.height);
        const d = c.getImageData(0, 0, cv.width, cv.height);
        const px = d.data;
        const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
        const LUT = new Float32Array(256).map((_, i) => lin(i));
        for (let i = 0; i < px.length; i += 4) {
          const L = 0.2126 * LUT[px[i]] + 0.7152 * LUT[px[i + 1]] + 0.0722 * LUT[px[i + 2]];
          px[i + 3] = Math.round(px[i + 3] * clamp01((LUM_LIGHT - L) / (LUM_LIGHT - LUM_DARK)));
        }
        c.putImageData(d, 0, 0);
        m.source = cv;
      } catch { m.source = null; }
      m.ready = true;
      onReady();
    };
    copy.onerror = () => { m.ready = true; };
    copy.src = url;
    return null;
  }
  // Getekend vlak van een img met object-fit contain/cover (midden), in pixels t.o.v. de kaart
  function drawnRect(img, r, ox, oy) {
    const nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return null;
    const fit = getComputedStyle(img).objectFit;
    let w = r.width, h = r.height;
    if (fit === 'contain' || fit === 'cover') {
      const s = (fit === 'contain' ? Math.min : Math.max)(r.width / nw, r.height / nh);
      w = nw * s; h = nh * s;
    }
    return { x: r.left - ox + (r.width - w) / 2, y: r.top - oy + (r.height - h) / 2, w, h, clip: { x: r.left - ox, y: r.top - oy, w: r.width, h: r.height } };
  }

  function edge(card) {
    const cv = document.createElement('canvas');
    cv.className = 'quote-slider_edge';
    cv.setAttribute('aria-hidden', 'true');
    card.appendChild(cv);
    const ctx = cv.getContext('2d');
    const tmp = document.createElement('canvas');
    const tctx = tmp.getContext('2d');
    const wrapper = card.querySelector('.swiper-wrapper');
    let dirty = true, inView = false, last = '', W = 0, H = 0, dpr = 1, b = [0, 0, 0, 0], color = '', light = '';
    function measure() {
      const cs = getComputedStyle(card);
      b = ['Top', 'Right', 'Bottom', 'Left'].map((k) => parseFloat(cs[`border${k}Width`]) || 0);
      color = cs.borderTopColor;
      light = getComputedStyle(document.documentElement).getPropertyValue('--swatch--light-150').trim() || '#f0f2f4';
      W = card.offsetWidth; H = card.offsetHeight; dpr = Math.min(window.devicePixelRatio || 1, 2);
      Object.assign(cv.style, { position: 'absolute', left: `${-b[3]}px`, top: `${-b[0]}px`, width: `${W}px`, height: `${H}px`, pointerEvents: 'none', zIndex: '4' });
      for (const c of [cv, tmp]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      dirty = true;
    }
    // één pad met de vier lijnen, in één keer gevuld (source-in zou bij losse fillRects de vorige wissen)
    const lines = (c) => {
      c.beginPath();
      c.rect(0, 0, W, b[0]); c.rect(0, H - b[2], W, b[2]);
      c.rect(0, 0, b[3], H); c.rect(W - b[1], 0, b[1], H);
      c.fill();
    };
    function paint() {
      const cr = card.getBoundingClientRect();
      const ox = cr.left, oy = cr.top; // randvak van de kaart (canvas begint op de buitenrand)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = color; lines(ctx); // lijn over de steen heen
      // lichte lijn, afgeknipt op de donkere delen van de stenen die over de rand liggen
      tctx.setTransform(1, 0, 0, 1, 0, 0);
      tctx.clearRect(0, 0, tmp.width, tmp.height);
      tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      let any = false;
      for (const img of card.querySelectorAll('.mineral-slide_visual img')) {
        const r = img.getBoundingClientRect();
        if (r.right < ox || r.left > ox + W || r.bottom < oy || r.top > oy + H) continue;
        const d = drawnRect(img, r, ox, oy);
        if (!d) continue;
        const touches = d.x < b[3] || d.x + d.w > W - b[1] || d.y < b[0] || d.y + d.h > H - b[2];
        if (!touches) continue;
        const src = darkMask(img, () => { dirty = true; });
        if (!src) continue;
        tctx.save();
        tctx.beginPath(); tctx.rect(d.clip.x, d.clip.y, d.clip.w, d.clip.h); tctx.clip();
        tctx.drawImage(src, d.x, d.y, d.w, d.h);
        tctx.restore();
        any = true;
      }
      if (!any) return;
      tctx.globalCompositeOperation = 'source-in';
      tctx.fillStyle = light; lines(tctx);
      tctx.globalCompositeOperation = 'source-over';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(tmp, 0, 0);
    }
    function frame() {
      if (!inView) return;
      requestAnimationFrame(frame);
      const key = `${wrapper ? wrapper.style.transform : ''}|${W}|${H}`;
      if (key !== last) { last = key; dirty = true; }
      if (!dirty) return;
      dirty = false;
      paint();
    }
    measure();
    new ResizeObserver(measure).observe(card);
    new IntersectionObserver(([e]) => { const was = inView; inView = e.isIntersecting; if (inView && !was) { dirty = true; requestAnimationFrame(frame); } }).observe(card);
  }

  function init() {
    document.querySelectorAll('[data-quote-slider]').forEach((card) => {
      setup(card.closest('section') || card.parentElement);
      edge(card);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
