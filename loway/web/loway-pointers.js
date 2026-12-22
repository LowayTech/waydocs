// The Rust editor exposes visible block rectangles in CSS pixels, in document
// order. Only relative positions inside a block leave this browser.
export function locate(rows, x, y) {
  for (let i = 0; i < rows.length; i += 5) {
    const u = (x - rows[i+1]) / rows[i+3], v = (y - rows[i+2]) / rows[i+4];
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1)
      return { block: rows[i], x: Math.round(u * 1000), y: Math.round(v * 1000) };
  }
}

export function project(rows, point) {
  if (!point || !Number.isInteger(point.x) || !Number.isInteger(point.y) ||
      point.x < 0 || point.x > 1000 || point.y < 0 || point.y > 1000) return;
  for (let i = 0; i < rows.length; i += 5) {
    if (rows[i] === point.block) {
      const x = rows[i+1] + rows[i+3] * point.x / 1000;
      const y = rows[i+2] + rows[i+4] * point.y / 1000;
      return { x, y, transform: `translate(${x}px,${y}px)` };
    }
  }
}

function marker(layer) {
  const el = document.createElement("div");
  el.className = "lw-pointer";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = '<svg width="22" height="24" viewBox="0 0 22 24"><path d="M1 1L20 14L11 15L6 23Z" fill="currentColor" stroke="white" stroke-width="1.6" stroke-linejoin="round"/></svg><span><b dir="auto"></b></span>';
  layer.append(el);
  return el;
}

// `opts.every`: the least time between two packets sent (Firestore: 400 ms; the live channel, loway-live.js: 50 ms),
// read at each one, as the live channel can close;
// `opts.frame`: how often the others are redrawn. The glide between two packets lasts as long as they were apart.
export function pointers(layer, uid, here, others, publish, tint, opts = {}) {
  const frame = opts.frame ?? 80;
  const visible = new Map();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let path = [], note, sent = false, lastSample = 0, lastSend = 0;
  function clear() { path = []; }
  function hide() {
    clear();
    if (sent && note && here().id === note && navigator.onLine) publish(null);
    sent = false;
  }
  addEventListener("pointermove", e => {
    const n = here();
    if (n.id !== note || e.pointerType === "touch" ||
        e.target.tagName !== "CANVAS" || e.target.closest("#lw-nick")) return hide();
    if (!n.rows) return;
    const p = locate(n.rows, e.clientX, e.clientY);
    // Blank space between blocks has no anchor. Keep the last sample until
    // the next block or normal inactivity expiry instead of clearing it.
    if (!p) return;
    // Keep the last position even when the mouse stops between samples.
    if (path.length && e.timeStamp - lastSample < 65) {
      path[path.length - 1] = p;
      return;
    }
    lastSample = e.timeStamp;
    path.push(p);
    if (path.length > 6) path.shift();
  }, true);
  document.addEventListener("pointerleave", hide);
  addEventListener("blur", hide);
  addEventListener("offline", hide);
  document.addEventListener("visibilitychange", () => { if (document.hidden) hide(); });

  setInterval(() => {
    const n = here(), now = Date.now();
    if (note !== n.id) { clear(); sent = false; note = n.id; }
    const peers = note && navigator.onLine && !document.hidden ?
      others().filter(p => p.uid !== uid && p.noteId === note && typeof p.ts?.toMillis === "function" && now - p.ts.toMillis() < 60000) : [];
    window.LOWAY_POINTERS = peers.length > 0;
    if (!peers.length) hide();
    if (path.length && now - lastSend >= (opts.every ?? 400) && publish(path)) {
      clear();
      sent = true;
      lastSend = now;
    }

    const seen = new Set();
    for (const p of peers) {
      const packet = p.pointer;
      if (!Array.isArray(packet?.points) || packet.points.length > 6 ||
          typeof packet.at?.toMillis !== "function" || Math.abs(now - packet.at.toMillis()) > 4500) continue;
      const points = packet.points.map(q => project(n.rows || [], q));
      const end = points.at(-1);
      const prior = visible.get(p.uid);
      // Layout can be unavailable for one or two editor ticks during reflow.
      if (!end && prior?.note === note && now - prior.drawn < 320) {
        seen.add(p.uid);
        continue;
      }
      if (!end || end.y < 48 || end.y > innerHeight || end.x < 0 || end.x > innerWidth) continue;
      seen.add(p.uid);
      const item = prior || { el: marker(layer) };
      item.note = note;
      item.drawn = now;
      visible.set(p.uid, item);
      const el = item.el, stamp = packet.at.toMillis();
      if (!item.stamp || item.nick !== p.nick) {
        if (item.stamp) el.classList.remove(`t${tint(item.nick)}`);
        el.classList.add(`t${tint(p.nick)}`);
        item.nick = p.nick;
        el.querySelector("b").textContent = String(p.nick || "Equipe").slice(0, 48);
      }
      if (item.stamp !== stamp || item.transform !== end.transform) {
        const from = getComputedStyle(el).transform;
        item.animation?.cancel();
        if (item.stamp && item.stamp !== stamp && !reduced.matches) {
          const frames = points.filter(Boolean).map(q => ({ transform: q.transform }));
          item.animation = el.animate([{ transform: from }, ...frames], Math.max(40, Math.min(360, stamp - item.stamp)));
        }
        el.style.transform = end.transform;
        el.classList.toggle("left", end.x > innerWidth - 165);
        el.classList.toggle("above", end.y > innerHeight - 50);
        item.stamp = stamp;
        item.transform = end.transform;
      }
    }
    for (const [id, item] of visible) if (!seen.has(id)) { item.el.remove(); visible.delete(id); }
  }, frame);
}
