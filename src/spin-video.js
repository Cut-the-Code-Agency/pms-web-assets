// Gedeeld door stone-travel.js en card-spin.js: één doorzichtige draaivideo per mineraal (map spin/<slug>/),
// voor de hele pagina. De reizende steen en de draaiende kaart tekenen hetzelfde <video>-element op hun eigen canvas,
// zodat de overdracht van de een naar de ander op hetzelfde beeld gebeurt (geen sprong in de draaiing).
// Het register staat op window, zodat twee losse bundels (twee scripttags) dezelfde video delen.
//
// getSpinVideo(slug, scriptSrc) → { video, want(who, on) }
//   want: wie de video nodig heeft (reizende steen, kaart); hij speelt zolang er minstens één is, anders pauze.

// WebKit (Safari, en elke browser op iPhone/iPad) speelt alpha alleen in HEVC; Chrome/Firefox elders alleen in WebM.
// Op de motor kiezen, niet op de browsernaam: Chrome op iOS is ook WebKit.
export const isWebKit = () => navigator.vendor === 'Apple Computer, Inc.' || /iP(hone|ad|od)/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function getSpinVideo(slug, scriptSrc) {
  const reg = (window.__pmsSpinVideos = window.__pmsSpinVideos || {});
  if (reg[slug]) return reg[slug];
  let holder = document.getElementById('pms-spin-videos');
  if (!holder) {
    holder = document.createElement('div');
    holder.id = 'pms-spin-videos';
    holder.setAttribute('aria-hidden', 'true');
    // in de DOM houden (Safari decodeert anders niet), maar onzichtbaar en zonder klikvlak
    Object.assign(holder.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', overflow: 'hidden', opacity: '0', pointerEvents: 'none', zIndex: '-1' });
    document.body.appendChild(holder);
  }
  const video = document.createElement('video');
  // CORS (jsDelivr stuurt access-control-allow-origin: *): canvassen met dit beeld blijven uitleesbaar
  // (stone-travel.js leest de donkere delen van de steen voor de lichte UI)
  video.crossOrigin = 'anonymous';
  video.muted = video.loop = video.playsInline = true;
  video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
  video.preload = 'auto';
  video.src = new URL(`../spin/${slug}/spin.${isWebKit() ? 'mp4' : 'webm'}`, scriptSrc).href;
  Object.assign(video.style, { width: '2px', height: '2px' });
  holder.appendChild(video);
  const wants = new Set();
  const entry = {
    video,
    want(who, on) {
      if (on) wants.add(who); else wants.delete(who);
      if (wants.size && !document.hidden) { if (video.paused) video.play().catch(() => {}); }
      else if (!video.paused) video.pause();
    },
  };
  document.addEventListener('visibilitychange', () => entry.want(null, false));
  reg[slug] = entry;
  return entry;
}

// Er is een echt videobeeld en de tijd loopt (Safari meldt 'playing' soms zonder beeld)
export const hasFrame = v => !v.paused && v.readyState >= 2 && v.currentTime > 0;
