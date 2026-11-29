// Demo recording overlay, injected into every page by scripts/record-demo.ts (page.addInitScript).
// Draws ON TOP of the real app — it never changes the app's data or markup:
//   a pointer that glides to the box being talked about, a highlight ring, a smooth zoom (CSS transform on <body>),
//   a clock pill ("14:05") with the scene title, and a subtitle bar for the voice-over line.
// The overlay lives on <html>, outside <body>, so the zoom doesn't scale it.
(() => {
  if (window.__demo) return;
  const css = `
    nextjs-portal, [data-nextjs-toast], [data-next-badge-root] { display: none !important; }
    body { transition: transform 750ms cubic-bezier(.2,.7,.2,1); }
    #demo-root { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
    #demo-cursor { position: absolute; left: 0; top: 0; width: 34px; height: 34px; transform: translate(-200px, -200px);
      transition: transform 650ms cubic-bezier(.3,.7,.2,1); filter: drop-shadow(0 3px 6px rgba(0,0,0,.35)); }
    #demo-cursor.click::after { content: ""; position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%;
      border: 3px solid #f97316; animation: demo-ping 500ms ease-out forwards; }
    @keyframes demo-ping { from { transform: scale(.4); opacity: 1 } to { transform: scale(2.2); opacity: 0 } }
    #demo-ring { position: absolute; border: 4px solid #f97316; border-radius: 16px; opacity: 0;
      box-shadow: 0 0 0 9999px rgba(15,23,42,.28), 0 0 24px rgba(249,115,22,.55);
      transition: all 450ms cubic-bezier(.3,.7,.2,1); }
    #demo-ring.on { opacity: 1; }
    #demo-caption { position: absolute; left: 50%; top: 14px; transform: translateX(-50%); display: flex; gap: 12px; align-items: center; opacity: 0; transition: opacity 300ms; }
    #demo-caption.on { opacity: 1; }
    #demo-clock { background: #f97316; color: #fff; font-weight: 800; font-size: 26px; padding: 6px 16px; border-radius: 999px; letter-spacing: .5px; }
    #demo-title { background: rgba(255,255,255,.95); color: #0f172a; font-weight: 700; font-size: 20px; padding: 8px 16px; border-radius: 12px;
      box-shadow: 0 4px 16px rgba(0,0,0,.15); }
    #demo-sub { position: absolute; left: 50%; bottom: 40px; transform: translateX(-50%); max-width: 1300px; text-align: center;
      background: rgba(15,23,42,.88); color: #fff; font-size: 28px; line-height: 1.35; padding: 14px 26px; border-radius: 14px; opacity: 0; transition: opacity 250ms; }
    #demo-sub.on { opacity: 1; }
  `;
  const arrow = '<svg viewBox="0 0 24 24" width="34" height="34"><path d="M3 2l7.5 19 2.6-7.9L21 10.5z" fill="#fff" stroke="#0f172a" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  let root, cursor, ring, cap, clockEl, titleEl, sub;
  function ensure() {
    if (root && root.isConnected) return;
    const style = document.createElement("style"); style.textContent = css; document.documentElement.appendChild(style);
    root = document.createElement("div"); root.id = "demo-root";
    root.innerHTML = '<div id="demo-ring"></div><div id="demo-cursor">' + arrow + '</div>' +
      '<div id="demo-caption"><span id="demo-clock"></span><span id="demo-title"></span></div><div id="demo-sub"></div>';
    document.documentElement.appendChild(root);
    cursor = root.querySelector("#demo-cursor"); ring = root.querySelector("#demo-ring");
    cap = root.querySelector("#demo-caption"); clockEl = root.querySelector("#demo-clock"); titleEl = root.querySelector("#demo-title");
    sub = root.querySelector("#demo-sub");
    const last = window.__demoState || {};
    if (last.cursor) cursor.style.transform = "translate(" + last.cursor[0] + "px," + last.cursor[1] + "px)";
    if (last.clock) setCaption(last.clock, last.title);
  }
  function setCaption(clock, title) {
    ensure(); clockEl.textContent = clock || ""; titleEl.textContent = title || "";
    clockEl.style.display = clock ? "" : "none"; titleEl.style.display = title ? "" : "none";
    cap.classList.toggle("on", !!(clock || title));
  }
  const api = {
    caption(clock, title) { window.__demoState = Object.assign(window.__demoState || {}, { clock, title }); setCaption(clock, title); },
    subtitle(text) { ensure(); sub.textContent = text || ""; sub.classList.toggle("on", !!text); },
    cursorTo(x, y) { ensure(); cursor.style.transform = "translate(" + x + "px," + y + "px)";
      window.__demoState = Object.assign(window.__demoState || {}, { cursor: [x, y] }); },
    clickFx() { ensure(); cursor.classList.remove("click"); void cursor.offsetWidth; cursor.classList.add("click"); },
    ring(r, pad) { ensure(); if (!r) { ring.classList.remove("on"); return; } pad = pad == null ? 10 : pad;
      Object.assign(ring.style, { left: (r.x - pad) + "px", top: (r.y - pad) + "px", width: (r.width + 2 * pad) + "px", height: (r.height + 2 * pad) + "px" });
      ring.classList.add("on"); },
    zoom(r, maxScale) {
      const vw = innerWidth, vh = innerHeight;
      const s = Math.max(1, Math.min(maxScale || 1.6, (vw * 0.82) / r.width, (vh * 0.72) / r.height));
      const dx = r.x + scrollX + r.width / 2, dy = r.y + scrollY + r.height / 2;   // element centre, document coords
      const tx = vw / 2 + scrollX - dx * s, ty = vh / 2 + scrollY - dy * s;
      clearTimeout(window.__demoUnzoomTimer); // a pending unzoom must not bring the scrollbar back mid-zoom
      document.documentElement.style.overflow = "hidden";
      document.body.style.transformOrigin = "0 0";
      document.body.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + s + ")";
      return s;
    },
    unzoom() {
      if (!document.body.style.transform) return;
      document.body.style.transform = "";
      clearTimeout(window.__demoUnzoomTimer);
      window.__demoUnzoomTimer = setTimeout(() => { document.documentElement.style.overflow = ""; }, 800);
    },
  };
  window.__demo = api;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ensure); else ensure();
})();
