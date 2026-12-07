// A visible mouse pointer for a bot's browser (bot_browser.serve loads it into every page with
// Playwright's --init-script). The browser runs without a window, so it draws no pointer of its own:
// this one glides to wherever the bot (or the owner, when they take over) moves the mouse, and pulses
// on each click, so the live view in the chat shows what the bot is pointing at.
// It is only a picture: aria-hidden (the bot's reading of the page skips it), never catches a click,
// and lives in its own closed shadow root (the page's styles can't reach it). It's added on the first
// mouse move, after the page has loaded and its own scripts have set it up.
(() => {
  if (window.top !== window || window.__stackeePointer) return;
  window.__stackeePointer = true;
  const COLOR = "#ff6a3d";
  const KEY = "__stackee_pointer";
  let parts = null;

  function build() {
    const host = document.createElement("stackee-pointer");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        .arrow { position: fixed; left: 0; top: 0; width: 26px; height: 26px; opacity: 0;
          transition: transform 420ms cubic-bezier(.22,1,.36,1), opacity 200ms ease;
          filter: drop-shadow(0 2px 3px rgba(15,23,42,.35)); will-change: transform; }
        .ring { position: fixed; left: 0; top: 0; width: 34px; height: 34px; margin: -17px 0 0 -17px;
          border-radius: 50%; border: 3px solid ${COLOR}; background: ${COLOR}33; opacity: 0;
          transform: scale(.2); }
        .ring.go { animation: pulse 650ms ease-out; }
        @keyframes pulse { 0% { opacity: .95; transform: scale(.2); } 100% { opacity: 0; transform: scale(1.6); } }
        @media (prefers-reduced-motion: reduce) { .arrow { transition: opacity 200ms ease; } .ring.go { animation-duration: 1ms; } }
      </style>
      <div class="ring"></div>
      <svg class="arrow" viewBox="0 0 26 26" xmlns="http://www.w3.org/2000/svg">
        <path d="M4 2.5 L4 21 L9.2 16.2 L12.6 23.6 L16 22.1 L12.7 14.8 L20 14.6 Z"
          fill="${COLOR}" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>
      </svg>`;
    (document.documentElement || document).appendChild(host);
    parts = { host, arrow: root.querySelector(".arrow"), ring: root.querySelector(".ring") };
    try {
      const last = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (last) place(last.x, last.y, false);
    } catch (_) {}
  }

  function ensure() {
    if (!parts || !parts.host.isConnected) build();
    return parts;
  }

  function place(x, y, glide = true) {
    const p = ensure();
    if (!glide) p.arrow.style.transition = "none";
    p.arrow.style.transform = `translate(${x - 4}px, ${y - 2.5}px)`;
    p.arrow.style.opacity = "1";
    if (!glide) requestAnimationFrame(() => (p.arrow.style.transition = ""));
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ x, y }));
    } catch (_) {}
  }

  function pulse(x, y) {
    const p = ensure();
    p.ring.style.left = `${x}px`;
    p.ring.style.top = `${y}px`;
    p.ring.classList.remove("go");
    void p.ring.offsetWidth; // restart the animation
    p.ring.classList.add("go");
  }

  window.addEventListener("mousemove", (e) => place(e.clientX, e.clientY), { capture: true, passive: true });
  window.addEventListener("mousedown", (e) => {
    place(e.clientX, e.clientY);
    pulse(e.clientX, e.clientY);
  }, { capture: true, passive: true });
})();
