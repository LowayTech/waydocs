// Waydocs: the live channel for where the others are (caret and mouse pointer), on Firebase's Realtime
// Database (a socket, tens of ms) instead of Firestore documents (a write that settles in hundreds of ms
// and is meant for about one change a second). Only the note open here is listened to: its "room" is
// rooms/<hash of the note's id>, one entry per person ({n: nickname, b: block, o: offset, p: pointer
// samples}), removed by the server when the tab goes away (onDisconnect).
// Rules: loway/firebase/database.rules.json, which let in only who is on the `access` list (`share`, below).
// Without `databaseURL` in loway-config.js, or when the database does not answer, `live()` gives null and
// loway.js keeps the Firestore presence as before. Refused later on (the person was taken off the list, the
// rules changed), it closes and says so once (`onDown`), and loway.js goes back to the Firestore presence.
export async function live({ app, cdn, uid, nick, databaseURL }) {
  if (!databaseURL) return null;
  const db = await import(`${cdn}/firebase-database.js`);
  const base = db.getDatabase(app, databaseURL);
  // connected and allowed to write, within a few seconds, or not used at all
  const ok = await new Promise((resolve) => {
    let off = null, done = false;
    const end = (r) => { if (done) return; done = true; clearTimeout(stop); setTimeout(() => off?.()); resolve(r); };
    const stop = setTimeout(() => end(false), 6000);
    off = db.onValue(db.ref(base, ".info/connected"), (s) => {
      if (s.val() !== true || done) return;
      db.set(db.ref(base, `rooms/_check/${uid}`), { n: String(nick).slice(0, 48) })
        .then(() => { db.remove(db.ref(base, `rooms/_check/${uid}`)).catch(() => {}); end(true); }, (e) => { console.warn("waydocs: canal ao vivo sem permissão", e); end(false); });
    });
  });
  if (!ok) { db.goOffline(base); return null; }

  const name = String(nick).slice(0, 48);
  const roomOf = async (id) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)))].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
  let note = "", mine = null, unlisten = null, peers = new Map(), joining = Promise.resolve(), changed = () => {}, down = () => {}, over = false;
  const last = { b: null, o: 0 };
  // The others in the room, in the shape loway.js and loway-pointers.js read from Firestore presence:
  // times are when the packet reached this browser (no clock of another computer involved).
  const list = () => [...peers.values()];
  const take = (key, v) => {
    if (key === uid || !v || typeof v.n !== "string") { peers.delete(key); return; }
    const now = Date.now(), prior = peers.get(key);
    const pts = Array.isArray(v.p) ? v.p : v.p && typeof v.p === "object" ? Object.values(v.p) : null;
    const moved = pts && JSON.stringify(pts) !== prior?.raw;
    const at = moved ? now : prior?.pointerAt ?? 0;
    peers.set(key, {
      uid: key, nick: v.n, noteId: note, block: typeof v.b === "number" ? v.b : null, off: typeof v.o === "number" ? v.o : 0,
      ts: { toMillis: () => Date.now() }, raw: pts ? JSON.stringify(pts) : null, pointerAt: at,
      pointer: pts ? { points: pts, at: { toMillis: () => at } } : null,
    });
  };
  const close = (e) => {
    if (over) return;
    over = true; console.warn("waydocs: canal ao vivo recusado, usando o Firestore", e);
    unlisten?.(); unlisten = null; mine = null; peers = new Map();
    db.goOffline(base); down();
  };
  // The server drops the entry, and forgets the onDisconnect, whenever the socket falls (sleep, a change of
  // network), and the rules refuse a caret without `n`: write the whole entry again on every connection.
  const enter = () => {
    const at = mine;
    if (!at) return;
    db.onDisconnect(at).remove().catch(() => {});
    db.set(at, { n: name, ...(last.b != null ? { b: last.b, o: last.o } : {}) }).catch((e) => { if (at === mine) close(e); });
  };
  db.onValue(db.ref(base, ".info/connected"), (s) => { if (s.val() === true) enter(); });
  const join = (id) => joining = joining.then(async () => {
    if (over || id === note) return;
    if (unlisten) { unlisten(); unlisten = null; }
    if (mine) { db.onDisconnect(mine).cancel().catch(() => {}); db.remove(mine).catch(() => {}); mine = null; }
    peers = new Map(); note = id; changed();
    if (!id) return;
    const room = db.ref(base, `rooms/${await roomOf(id)}`);
    if (over || note !== id) return;
    mine = db.child(room, uid);
    enter();
    // the server also ends the listening when the person may no longer read the room
    const gone = (e) => { if (note === id) close(e); };
    const offs = [
      db.onChildAdded(room, (s) => { take(s.key, s.val()); changed(); }, gone),
      db.onChildChanged(room, (s) => { take(s.key, s.val()); changed(); }, gone),
      db.onChildRemoved(room, (s) => { peers.delete(s.key); changed(); }, gone),
    ];
    unlisten = () => offs.forEach((f) => f());
    if (over) unlisten();
  });
  // writes go out as they come: the socket keeps their order and nothing waits for an answer. One refused may only
  // have arrived after the server dropped the entry: the whole entry is written again, and that one has to go through
  const put = (patch) => { const at = mine; if (at) db.update(at, patch).catch(() => { if (at === mine) enter(); }); };
  return {
    join,
    peers: list,
    onChange: (f) => { changed = f; },
    onDown: (f) => { down = f; },
    caret: (b, o) => { if (b === last.b && o === last.o) return; last.b = b; last.o = o; put(b == null ? { b: null, o: null } : { b, o }); },
    pointer: (points) => { put({ p: points && points.length ? points : null }); return true; },
  };
}

/// Who may use the live channel: the active members, as the `access` list the database's rules read (they can't read
/// Firestore's `members`). An administrator's page writes it whole, so who left is not on it any more.
export const accessOf = (members) => Object.fromEntries(members.filter((m) => m.active === true && m.email && !/[$#[\]/\s]/.test(m.email)).map((m) => [m.email.toLowerCase().replaceAll(".", ","), true]));
export async function share({ databaseURL, token, members }) {
  const r = await fetch(`${databaseURL}/access.json?print=silent&auth=${encodeURIComponent(await token())}`, { method: "PUT", body: JSON.stringify(accessOf(members)) });
  if (!r.ok) throw new Error(`access: ${r.status}`);
}
