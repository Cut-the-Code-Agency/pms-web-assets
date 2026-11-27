// Link preview: lijst met links met een schermvullende foto erachter (Services Overview op Home en Products).
// Gebruikt de GSAP die Webflow zelf laadt (Site settings › GSAP); laadt zelf niets.
//
// Webflow-markup:
//   [data-link-preview="section"]   de sectie (wrapper)
//   [data-link-preview="list"]      de lijst met items
//   [data-link-preview="item"]      één dienst (component Service Link, met data-trigger="hover focus")
//   [data-link-preview="image"]     verborgen houder met de foto van het item (<img>)
//   [data-link-preview="stage"]     het vaste (sticky) vlak achter de lijst, met donkere overlay
//
// Desktop (muis, ≥ 992 px): bij het laden staat de foto van het eerste item. Hover (of
// toetsenbordfocus) over een item laat de achtergrond vloeiend overgaan naar de foto van dat item;
// die foto blijft staan tot je over een ander item gaat (muis eraf verandert niets). Het blauwe
// vierkantje en het opschuiven van de naam zijn CSS (Lumos-trigger op het item, hover/focus).
// Mobiel en tablet: het item in het midden van het scherm is actief (vierkantje via dezelfde
// trigger-variabelen, inline gezet); pas als het scrollen stilstaat vloeit de foto van dat item over,
// zodat snel scrollen niet alle foto's langs laat flitsen.
// Elke overgang legt een nieuwe kopie van de foto bovenop en vloeit die in; wat eronder ligt blijft
// staan tot de nieuwe foto er helemaal is. Zo loopt ook snel heen en weer of onderbroken hoveren
// altijd vloeiend, ook terug naar een foto die net nog half zichtbaar was.
// Timing: decisions/motion.md.

(() => {
  const HOVER_FADE = 0.75; // desktop: achtergrond vloeit over bij hover
  const FADE = 1.2; // mobiel: langzaam overvloeien na het scrollen
  const SETTLE = 250; // ms stilstand na het scrollen voordat de foto wisselt (mobiel)

  function init() {
    const gsap = window.gsap;
    if (!gsap) return;

    let fadeEase = 'sine.inOut';
    if (window.CustomEase) {
      gsap.registerPlugin(window.CustomEase);
      fadeEase = window.CustomEase.create('pmsFade', '0.5,0,0.5,1');
    }

    const desktop = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 992px)');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

    document.querySelectorAll('[data-link-preview="section"]').forEach((section) => {
      const list = section.querySelector('[data-link-preview="list"]');
      const items = [...section.querySelectorAll('[data-link-preview="item"]')];
      const stage = section.querySelector('[data-link-preview="stage"]');
      if (!list || !items.length || !stage) return;

      const sources = items.map((item) => item.querySelector('[data-link-preview="image"] img'));

      // Eén verborgen sjabloon per item (laadt de foto vooraf); getoond wordt altijd een kopie.
      const templates = sources.map((src) => {
        const img = document.createElement('img');
        img.className = 'services-overview_media';
        img.alt = '';
        img.decoding = 'async';
        img.setAttribute('aria-hidden', 'true');
        if (src) {
          if (src.srcset) img.srcset = src.srcset;
          img.sizes = '100vw';
          img.src = src.currentSrc || src.src;
        }
        stage.insertBefore(img, stage.firstChild);
        gsap.set(img, { opacity: 0, zIndex: 0 });
        return img;
      });

      // Kopieën in beeld, oudste eerst. Ze staan in die volgorde in de DOM met dezelfde z-index,
      // dus de nieuwste ligt altijd bovenop (de overlay heeft z-index 3 en blijft erboven).
      let shown = [];
      let photo = -1;

      const clear = () => {
        shown.forEach((img) => {
          gsap.killTweensOf(img);
          img.remove();
        });
        shown = [];
      };

      const show = (index, duration) => {
        if (index === photo || !templates[index] || !templates[index].src) return;
        photo = index;
        const img = templates[index].cloneNode();
        img.removeAttribute('style');
        stage.insertBefore(img, templates[0]);
        shown.push(img);
        const done = () => {
          // Alles onder deze foto is nu bedekt en mag weg.
          const at = shown.indexOf(img);
          if (at > 0) {
            shown.slice(0, at).forEach((old) => {
              gsap.killTweensOf(old);
              old.remove();
            });
            shown = shown.slice(at);
          }
        };
        if (!duration || reduce.matches) {
          gsap.set(img, { opacity: 1, scale: 1, zIndex: 1 });
          done();
          return;
        }
        gsap.fromTo(
          img,
          { opacity: 0, scale: 1.04, zIndex: 1 },
          { opacity: 1, scale: 1, duration, ease: fadeEase, onComplete: done }
        );
      };

      // ---- Actief item op mobiel: vierkantje via de Lumos-triggervariabelen (zelfde CSS als hover) ----
      let active = -1;
      const mark = (index) => {
        active = index;
        items.forEach((item, i) => {
          if (i === index) {
            item.style.setProperty('--_trigger---on', '0');
            item.style.setProperty('--_trigger---off', '1');
          } else {
            item.style.removeProperty('--_trigger---on');
            item.style.removeProperty('--_trigger---off');
          }
        });
      };

      // ---- Desktop: foto wisselt bij hover of toetsenbordfocus en blijft staan ----
      items.forEach((item, index) => {
        item.addEventListener('mouseenter', () => {
          if (desktop.matches) show(index, HOVER_FADE);
        });
        item.addEventListener('focusin', (e) => {
          if (!desktop.matches || !e.target.matches(':focus-visible')) return;
          show(index, HOVER_FADE);
        });
      });

      // ---- Mobiel en tablet: actief item = het item in het midden van het scherm ----
      let settle = 0;
      let ticking = false;
      const pick = (instant) => {
        ticking = false;
        if (desktop.matches) return;
        const middle = window.innerHeight / 2;
        let best = 0;
        let distance = Infinity;
        items.forEach((item, index) => {
          const box = item.getBoundingClientRect();
          const d = Math.abs(box.top + box.height / 2 - middle);
          if (d < distance) {
            distance = d;
            best = index;
          }
        });
        if (best !== active) mark(best);
        clearTimeout(settle);
        if (instant === true) show(best, 0);
        else settle = setTimeout(() => show(best, FADE), SETTLE);
      };
      const onScroll = () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(pick);
        }
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);

      // Start en wisselen tussen desktop en mobiel.
      const reset = () => {
        clearTimeout(settle);
        clear();
        photo = -1;
        mark(-1);
        if (desktop.matches) show(0, 0);
        else pick(true);
      };
      desktop.addEventListener('change', reset);
      reset();
    });
  }

  if (document.readyState === 'complete') init();
  else window.addEventListener('load', init);
})();
