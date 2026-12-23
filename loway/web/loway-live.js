// Waydocs: the live channel for where the others are (caret and mouse pointer), on Firebase's Realtime
// Database (a socket, tens of ms) instead of Firestore documents (a write that settles in hundreds of ms
// and is meant for about one change a second, each one a read for everyone looking). Two "rooms" are listened to,
// with one entry per person in each, removed by the server when the tab goes away (onDisconnect):
//   rooms/  the note open here: {n: nickname, b: block, o: offset, p: pointer samples}
//   team/   who is around: {n: nickname, i: the note's id, t: its title, s: the line they are on}
// Who gets in is the server's to say (/api/live, loway/api/worker.js): it looks the person up in `members` and gives
// the key of the next minutes, which the rooms' names are made from (a hash of the key and the note's id).
// Everyone moves to new rooms as the key changes, so who was taken off the team is left in empty ones, with no
// administrator's page involved. The rules (loway/firebase/database.rules.json) list no room to anyone.
// Without `databaseURL` in loway-config.js, a key, or an answer from the database, `live()` gives null and
// loway.js keeps the Firestore presence as before. Refused later on (no key any more, the rules changed), it
// closes and says so once (`onDown`), and loway.js goes back to the Firestore presence.
// `hold`: the same connection carries the notes (loway-notes.js), and stays open without the channel.
export async function live({ app, cdn, uid, nick, databaseURL, token, hold = false }) {
  if (!databaseURL) return null;
  // {key, until}: `until` by this computer's clock, from the time left the server gives
  const grant = async () => {
    const r = await fetch("/api/live", { headers: { Authorization: `Bearer ${await token()}` }, cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw Object.assign(new Error(`/api/live: ${r.status}`), { refused: r.status === 401 || r.status === 403 });
    const { key, left } = await r.json();
    if (typeof key !== "string" || !key || !(left > 0)) throw new Error("/api/live: sem chave");
    return { key, until: Date.now() + left };
  };
  const roomOf = async (id) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${pass.key}/${id}`)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  let pass;
  try { pass = await grant(); } catch (e) { console.warn("waydocs: canal ao vivo sem chave, usando o Firestore", e); return null; }
  const db = await import(`${cdn}/firebase-database.js`);
  const base = db.getDatabase(app, databaseURL);
  const check = db.ref(base, `rooms/${await roomOf("")}/${uid}`);
  // connected and allowed to write, within a few seconds, or not used at all
  const ok = await new Promise((resolve) => {
    let off = null, done = false;
    const end = (r) => { if (done) return; done = true; clearTimeout(stop); setTimeout(() => off?.()); resolve(r); };
    const stop = setTimeout(() => end(false), 6000);
    off = db.onValue(db.ref(base, ".info/connected"), (s) => {
      if (s.val() !== true || done) return;
      db.set(check, { n: String(nick).slice(0, 48) })
        .then(() => { db.remove(check).catch(() => {}); end(true); }, (e) => { console.warn("waydocs: canal ao vivo sem permissão", e); end(false); });
    });
  });
  if (!ok) { if (!hold) db.goOffline(base); return null; }

  const name = String(nick).slice(0, 48);
  const seats = [];
  let changed = () => {}, around = () => {}, down = () => {}, over = false, renewing = false, timer = 0;
  const last = { b: null, o: 0 }, spot = { i: "", t: "", s: "" };
  const close = (e) => {
    if (over) return;
    over = true; clearTimeout(timer); console.warn("waydocs: canal ao vivo recusado, usando o Firestore", e);
    for (const s of seats) s.shut();
    if (!hold) db.goOffline(base); down();
  };
  // One person's place in a room under `at`. `entry`: all of what is written there; `read`: another's entry as the page
  // uses it (`prior`: what it was), null for one that is not right; `tell`: somebody came, moved or left.
  const seat = (at, entry, read, tell) => {
    let id = "", mine = null, unlisten = null, who = new Map(), joining = Promise.resolve();
    // The server drops the entry, and forgets the onDisconnect, whenever the socket falls (sleep, a change of
    // network), and the rules refuse a part of an entry without `n`: write it whole again on every connection.
    const enter = () => {
      const me = mine;
      if (!me) return;
      if (Date.now() >= pass.until) return void renew();
      db.onDisconnect(me).remove().catch(() => {});
      db.set(me, entry()).catch((e) => { if (me === mine) close(e); });
    };
    const leave = () => {
      unlisten?.(); unlisten = null;
      if (mine) { db.onDisconnect(mine).cancel().catch(() => {}); db.remove(mine).catch(() => {}); mine = null; }
    };
    const take = (s) => {
      const v = s.val(), next = s.key !== uid && v && typeof v.n === "string" ? read(s.key, v, who.get(s.key), id) : null;
      if (next) who.set(s.key, { ...next, key: pass.key }); else who.delete(s.key);
      tell();
    };
    // `again`: the same room, under the new key
    const join = (to, again) => joining = joining.then(async () => {
      if (again) to = id;
      if (over || (to === id && !again)) return;
      leave();
      if (!again) { who = new Map(); id = to; tell(); }
      if (!to) return;
      const { key } = pass, room = db.ref(base, `${at}/${await roomOf(to)}`);
      if (over || key !== pass.key) return;
      mine = db.child(room, uid);
      enter();
      // the server also ends the listening when the person may no longer read the room
      const gone = (e) => { if (unlisten === off) close(e); };
      // this person's entry goes away with another tab of theirs: this one is still here
      const offs = [db.onChildAdded(room, take, gone), db.onChildChanged(room, take, gone), db.onChildRemoved(room, (s) => { if (s.key === uid) enter(); else { who.delete(s.key); tell(); } }, gone)];
      const off = unlisten = () => offs.forEach((f) => f());
      // the others change rooms at about the same time: theirs stay drawn meanwhile, and who did not come is dropped
      if (again) setTimeout(() => { for (const [k, p] of who) if (p.key !== pass.key) who.delete(k); tell(); }, 5000);
    });
    // writes go out as they come: the socket keeps their order and nothing waits for an answer. One refused may only
    // have arrived after the server dropped the entry: the whole entry is written again, and that one has to go through
    const put = (patch) => { const me = mine; if (me && Date.now() >= pass.until) renew(); else if (me) db.update(me, patch).catch(() => { if (me === mine) enter(); }); };
    const s = { join, enter, put, list: () => [...who.values()], empty() { leave(); who = new Map(); tell(); }, shut() { unlisten?.(); unlisten = null; mine = null; who = new Map(); } };
    seats.push(s);
    return s;
  };
  // Both in the shape of the Firestore presence, which loway.js and loway-pointers.js read as well: times are when the
  // packet reached this browser (no clock of another computer involved).
  const ts = { toMillis: () => Date.now() };
  const note = seat("rooms", () => ({ n: name, ...(last.b != null ? { b: last.b, o: last.o } : {}) }), (key, v, prior, id) => {
    const pts = Array.isArray(v.p) ? v.p : v.p && typeof v.p === "object" ? Object.values(v.p) : null, raw = pts ? JSON.stringify(pts) : null;
    const at = raw && raw !== prior?.raw ? Date.now() : prior?.pointerAt ?? 0;
    return { uid: key, nick: v.n, noteId: id, block: typeof v.b === "number" ? v.b : null, off: typeof v.o === "number" ? v.o : 0, ts, raw, pointerAt: at,
      pointer: pts ? { points: pts, at: { toMillis: () => at } } : null };
  }, () => changed());
  const words = (v) => typeof v === "string" ? v : "";
  const team = seat("team", () => ({ n: name, ...spot }), (key, v) => ({ uid: key, nick: v.n, noteId: words(v.i), noteTitle: words(v.t), snippet: words(v.s), ts }), () => around());
  db.onValue(db.ref(base, ".info/connected"), (s) => { if (s.val() === true) for (const x of seats) x.enter(); });
  // The next key, as this one ends. Out of the network it is asked for again a few times; with none, nobody is
  // read or written in the old room past its time.
  const renew = async (tries = 0) => {
    if (over || (renewing && !tries)) return;
    renewing = true; clearTimeout(timer);
    try { pass = await grant(); }
    catch (e) {
      if (over) return;
      if (e.refused || (tries >= 3 && globalThis.navigator?.onLine !== false)) return close(e);
      if (Date.now() >= pass.until) for (const s of seats) s.empty();
      timer = setTimeout(() => renew(tries + 1), 5000 * Math.min(tries + 1, 3));
      return;
    }
    if (over) return;
    renewing = false; plan(); for (const s of seats) s.join("", true);
  };
  const plan = () => { timer = setTimeout(() => renew(), Math.max(0, pass.until - Date.now()) + 250); };
  plan();
  team.join("team");
  return {
    join: (id) => note.join(id),
    peers: note.list,
    people: team.list,
    onChange: (f) => { changed = f; },
    onPeople: (f) => { around = f; f(); },
    onDown: (f) => { down = f; },
    caret: (b, o) => { if (b === last.b && o === last.o) return; last.b = b; last.o = o; note.put(b == null ? { b: null, o: null } : { b, o }); },
    pointer: (points) => { note.put({ p: points && points.length ? points : null }); return true; },
    // what the others see of this person in Pessoas
    here: (id, title, line) => {
      const next = { i: String(id).slice(0, 1000), t: String(title).slice(0, 300), s: String(line).slice(0, 300) };
      if (next.i === spot.i && next.t === spot.t && next.s === spot.s) return;
      Object.assign(spot, next); team.put(next);
    },
  };
}
