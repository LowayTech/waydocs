// Waydocs: the notes on Firebase's Realtime Database, which doesn't count reads (Firestore gives 50 thousand a day, and
// every save of a note was one for each person with the app open). Notes, folders and boards live there, at `files/<id>`:
//   {path, dir, deleted, to?, by, byUid, ts, v, t | d}   t: the text; d: base64, for what is not UTF-8; v: 1, 2, 3…
// Pictures and other binaries (`heavy`) stay in Firestore, which counts documents and not their size, as do the tasks,
// the chat, the comments, the sheets and the members. Who may read and write comes from `members/<e-mail, dots as
// commas>` here ({active, role, name}), a copy of Firestore's kept by the administrators' panel (`mirror`).
// `state/notes` says that the notes moved (`migrate`); until then everything goes on in Firestore.
//
// loway-sync.js doesn't know the difference: `store()` gives it Firestore's few functions over this database.
// - A write goes by REST, all its files at once or none. The rules take a file only as version v + 1 of what is there, so
//   one written over an older reading is refused, and the reading is made again: that is the transaction.
// - What the others wrote comes by the SDK's socket (`follow`): the files changed since the last time, over a copy in IndexedDB.
import { b64, bytesOf, merge3, unb64 } from "./loway-sync.js?v=__BUILD__";

export const heavy = (path) => /\.(png|jpe?g|gif|webp|bmp|avif|svg|ico|pdf|zip|mp[34]|m4a|mov|webm|wav|ogg|sqlite3?|db|qmdb|ttf|otf|woff2?|docx?|xlsx?|pptx?)$/i.test(path);
const NOW = { ".sv": "timestamp" }, SLACK = 10 * 60 * 1000, MARK = "waydocs.notes.home";
export const keyOf = (mail) => mail.toLowerCase().replaceAll(".", ",");

/// A file as loway-sync.js has it (`data` in base64) to and from what is kept here.
export function pack({ data, ts, ...f }, v) {
  const out = { ...f, ts: NOW, v };
  if (f.dir || f.deleted) return out;
  const bytes = unb64(data || "");
  try { out.t = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { out.d = data; }
  return out;
}
export const unpack = ({ t, d, v, ts, ...f }) => ({ ...f, dir: !!f.dir, deleted: !!f.deleted, data: d ?? (t ? b64(new TextEncoder().encode(t)) : ""), ts: { toMillis: () => ts ?? 0 } });

/// The database by REST: `ask(path, {method, body}, query)`, with Firestore's error codes.
export function rest({ url, token, fetch = (...a) => globalThis.fetch(...a) }) {
  return async (path, { method = "GET", body } = {}, query = "") => {
    let r;
    try { r = await fetch(`${url}/${path.split("/").map(encodeURIComponent).join("/")}.json?auth=${await token()}${query}`, { method, cache: "no-store", signal: AbortSignal.timeout(20000), ...(body !== undefined && { body: JSON.stringify(body) }) }); }
    catch (e) { throw Object.assign(new Error("O banco das notas não respondeu."), { code: "unavailable", cause: e }); }
    if (r.status === 204) return null;
    if (r.ok) return r.json();
    r.body?.cancel().catch(() => {});
    throw Object.assign(new Error(`Realtime Database: ${r.status}`), { code: r.status === 401 || r.status === 403 ? "permission-denied" : r.status === 402 || r.status === 429 ? "resource-exhausted" : r.status === 400 ? "invalid-argument" : "unavailable", at: `${method} ${path.split("/")[0]}` });
  };
}

/// Firestore's functions as loway-sync.js calls them. `fs`, `db`: the real ones, for what is `heavy`. `known`: id -> the
/// version last seen (`follow` fills it in), which spares reading a file only to write over it.
export function store({ ask, fs, db, known = new Map(), pause = 60 }) {
  const read = async (id) => { const d = await ask(`files/${id}`); known.set(id, d?.v ?? 0); return d; };
  // `seen`: id -> the version the new content was made from
  const commit = async (list, seen, done) => {
    const far = list.filter(([, f]) => heavy(f.path)), near = list.filter(([, f]) => !heavy(f.path));
    if (far.length && !done.far) {
      const batch = fs.writeBatch(db); for (const [id, f] of far) batch.set(fs.doc(db, "files", id), { ...f, ts: fs.serverTimestamp() });
      await batch.commit(); done.far = true;
    }
    if (!near.length) return;
    const from = (id) => seen.get(id) ?? known.get(id) ?? 0;
    await ask("files", { method: "PATCH", body: Object.fromEntries(near.map(([id, f]) => [id, pack(f, from(id) + 1)])) }, "&print=silent");
    for (const [id] of near) known.set(id, from(id) + 1);
  };
  // the rules refuse an older version and a person without permission alike: refused with the versions still the same, it is the person.
  // Still changing after every try, it is the others writing: "aborted", which is tried again and is nobody's lack of permission.
  const again = async (e, k, ids, seen) => {
    if (e?.code !== "permission-denied" || !ids.length) throw e;
    const were = ids.map((id) => seen.get(id) ?? known.get(id) ?? 0), now = await Promise.all(ids.map(read));
    if (now.every((d, i) => (d?.v ?? 0) === were[i])) throw e;
    if (k >= 7) throw Object.assign(new Error("Outras pessoas estão gravando esta nota agora."), { code: "aborted", at: e.at });
    await new Promise((r) => setTimeout(r, pause * (k + 1) * Math.random()));
  };
  const near = (list) => list.filter(([, f]) => !heavy(f.path)).map(([id]) => id);
  return {
    doc: (_, __, id) => id, serverTimestamp: () => NOW,
    writeBatch() {
      const list = [], done = {};
      return { set: (id, f) => list.push([id, f]), async commit() { for (let k = 0; ; k++) try { return await commit(list, new Map(), done); } catch (e) { await again(e, k, near(list), new Map()); } } };
    },
    async runTransaction(_, f) {
      const done = {};
      for (let k = 0; ; k++) {
        const list = [], seen = new Map();
        const r = await f({ get: async (id) => { const d = await read(id); seen.set(id, d?.v ?? 0); return { exists: () => !!d, data: () => unpack(d) }; }, set: (id, x) => list.push([id, x]) });
        try { await commit(list, seen, done); return r; } catch (e) { await again(e, k, near(list), seen); }
      }
    },
  };
}

/// The copy kept in this browser: {all(): {docs, point}, put(docs, point)}; null where there is no IndexedDB.
export async function cabinet(name, idb = globalThis.indexedDB) {
  const wait = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  try {
    const open = idb.open(name, 1); open.onupgradeneeded = () => { open.result.createObjectStore("files"); open.result.createObjectStore("meta"); };
    const db = await wait(open), done = (t) => new Promise((res, rej) => { t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error); });
    return {
      async all() { const t = db.transaction(["files", "meta"]), f = t.objectStore("files"), [keys, docs, point] = await Promise.all([wait(f.getAllKeys()), wait(f.getAll()), wait(t.objectStore("meta").get("point"))]); return { docs: keys.map((k, i) => [k, docs[i]]), point: point ?? 0 }; },
      // the files and the point go together; another tab may already have a newer version
      async put(docs, point) {
        const t = db.transaction(["files", "meta"], "readwrite"), f = t.objectStore("files"), m = t.objectStore("meta"), end = done(t);
        for (const [id, d] of docs) { const r = f.get(id); r.onsuccess = () => { if ((r.result?.v ?? 0) <= d.v) f.put(d, id); }; }
        const p = m.get("point"); p.onsuccess = () => { if ((p.result ?? 0) < point) m.put(point, "point"); };
        await end;
      },
    };
  } catch (e) { console.warn("waydocs: cópia das notas neste navegador", e); return null; }
}

/// What is in the database, then what changes: `take(changes)` as Firestore's docChanges(), a write's files together.
/// `rt`: the SDK's module; `base`: its database; `ready`: the library can open.
export async function follow({ rt, base, box, known, take, ready, fail }) {
  const kept = await box?.all().catch((e) => console.warn("waydocs: cópia das notas neste navegador", e)) ?? { docs: [], point: 0 };
  const change = ([id, d]) => { known.set(id, Math.max(known.get(id) ?? 0, d.v)); return { type: "modified", id, doc: { data: () => unpack(d) } }; };
  let point = kept.docs.length ? kept.point : 0, open = !!kept.docs.length, whole = false, heap = new Map(), turn = null, saved = Promise.resolve();
  if (open) { take(kept.docs.map(change)); ready(); }
  const flush = () => {
    turn = null; const list = [...heap]; heap = new Map();
    for (const [, d] of list) point = Math.max(point, d.ts ?? 0);
    if (list.length) { take(list.map(change)); const at = point; saved = saved.then(() => box?.put(list, at)).catch((e) => console.warn("waydocs: cópia das notas neste navegador", e)); }
    if (!open) { open = true; ready(); }
  };
  const come = (s) => { heap.set(s.key, s.val()); if (whole) turn ??= setTimeout(flush); };
  const files = rt.query(rt.ref(base, "files"), rt.orderByChild("ts"), rt.startAt(Math.max(0, point - SLACK)));
  const offs = [rt.onChildAdded(files, come, fail), rt.onChildChanged(files, come, fail)];
  // after the first files, and before anything newer
  offs.push(rt.onValue(files, () => { if (!whole) { whole = true; flush(); } }, fail, { onlyOnce: true }));
  return () => offs.forEach((f) => f());
}

/// Where the notes are: "notes" (here) or "firestore". Without an answer, where they were the last time.
export async function home({ ask, storage = localStorage }) {
  try {
    const at = (await ask("state/notes")) ? "notes" : "firestore";
    storage.setItem(MARK, at); return at;
  } catch (e) { console.warn("waydocs: onde estão as notas", e); return storage.getItem(MARK) === "notes" ? "notes" : "firestore"; }
}
/// A person as the notes' rules know them; `m` null: taken off. Firestore's rules let anyone active read, whatever the
/// profile says, so one that is missing or spelt otherwise is a reader here.
const profile = (m) => ({ active: m.active === true, role: ["admin", "editor"].includes(m.role) ? m.role : "viewer", name: typeof m.name === "string" ? m.name : "" });
const fits = (mail) => !/[$#[\]/]/.test(mail); // what the database takes as a key
export const mirror = async (ask, mail, m) => fits(mail) ? ask(`members/${keyOf(mail)}`, { method: "PUT", body: m && profile(m) }) : console.warn("waydocs: este e-mail não cabe no Realtime Database", mail);

/// What is missing for this person to administer the notes' database, in words; "" when nothing is.
export async function missing({ ask, me }) {
  const key = keyOf(me.mail); let m;
  try { m = await ask(`members/${key}`); }
  catch (e) { if (e?.code !== "permission-denied") throw e; return "O Realtime Database recusou a leitura do seu cadastro. Publique as regras em Realtime Database › Regras (loway/firebase/database.rules.json) e confira se o seu e-mail está confirmado."; }
  if (!m || typeof m !== "object") return `Falta o seu cadastro em Realtime Database › Dados: dentro de members, crie a chave ${key}, com active, role e name.`;
  if (m.active !== true) return `No seu cadastro (members › ${key}), active precisa ser true do tipo booleano. Agora é ${JSON.stringify(m.active) ?? "vazio"}.`;
  if (m.role !== "admin") return `No seu cadastro (members › ${key}), role precisa ser admin. Agora é ${JSON.stringify(m.role) ?? "vazio"}.`;
  return "";
}

/// The whole copy put right by Firestore's list, which is what counts: a change made in Firebase's console, or one that failed half way.
export async function agree({ ask, me, people }) {
  const there = (await ask("members")) ?? {}, own = keyOf(me.mail), want = new Map(people.filter((p) => fits(p.email)).map((p) => [keyOf(p.email), p])), as = (p) => JSON.stringify(profile(p));
  if (!want.has(own)) return 0; // not a list to go by
  const wrong = [...want].filter(([k, p]) => k !== own && !(there[k] && JSON.stringify({ active: there[k].active, role: there[k].role, name: there[k].name }) === as(p)));
  const gone = Object.keys(there).filter((k) => k !== own && !want.has(k));
  for (const [, p] of wrong) await mirror(ask, p.email, p);
  for (const k of gone) await mirror(ask, k, null);
  return wrong.length + gone.length;
}

/// The administrator's move: the people, then every note, read back and compared, and only then `state/notes`. What was
/// written in Firestore meanwhile comes after. Nothing is deleted there. `changes(ms)`: Firestore's files newer than that.
export async function migrate({ ask, me, people, changes, say = () => {}, settle = 15000 }) {
  if (await ask("state/notes")) throw new Error("As notas já foram movidas.");
  const lack = await missing({ ask, me }); if (lack) throw new Error(lack);
  await agree({ ask, me, people });
  const same = (d, f) => !!d && d.path === f.path && !!d.deleted === !!f.deleted && !!d.dir === !!f.dir && (d.to ?? null) === (f.to ?? null) && unpack(d).data === (f.dir || f.deleted ? "" : f.data || "");
  const shape = ({ path, dir, deleted, data, to, by }) => ({ path, dir: !!dir, deleted: !!deleted, data: data || "", ...(deleted && to && { to }), by: by || "", byUid: me.uid });
  // one that can't be read, or that the rules here would not take, stays there and does not stop the others
  const left = new Set(), ok = ([id, f]) => (/^[0-9a-f]{40}$/.test(id) && f.path.length <= 1000 && (f.dir || f.deleted || bytesOf(f.data || ""))) || void left.add(f.path);
  const near = (list) => list.filter((x) => typeof x[1]?.path === "string" && x[1].path && !heavy(x[1].path) && ok(x)), time = (f) => f.ts?.toMillis?.() ?? 0;
  let last = 0; const moved = new Map();
  const copy = async (list) => {
    const there = (await ask("files")) ?? {}, todo = list.filter(([id, f]) => !same(there[id], f));
    for (let i = 0, n; i < todo.length; i = n) {
      let size = 0; for (n = i; n < todo.length && n - i < 200 && (n === i || size + (todo[n][1].data?.length ?? 0) < 5e6); n++) size += todo[n][1].data?.length ?? 0;
      await ask("files", { method: "PATCH", body: Object.fromEntries(todo.slice(i, n).map(([id, f]) => [id, pack(shape(f), (there[id]?.v ?? 0) + 1)])) }, "&print=silent");
      say(`Copiando as notas: ${n} de ${todo.length}`);
    }
    for (const [id, f] of list) { moved.set(id, f); last = Math.max(last, time(f)); }
  };
  await copy(near(await changes(0)));
  for (let k = 0; k < 5; k++) { const more = near(await changes(last)).filter(([id, f]) => time(f) > time(moved.get(id) ?? {})); if (!more.length) break; await copy(more); }
  say("Conferindo as cópias…");
  const there = (await ask("files")) ?? {}, wrong = [...moved].filter(([id, f]) => !same(there[id], f));
  if (wrong.length) throw new Error(`${wrong.length} arquivos não conferem. Nada mudou: as notas continuam no Firestore.`);
  await ask("state/notes", { method: "PUT", body: { at: NOW, by: me.uid } });
  say("Buscando as últimas mudanças… Não feche esta aba.");
  // the others' pages change over by themselves (loway.js); what they sent to Firestore until then is joined here
  await new Promise((r) => setTimeout(r, settle));
  for (const [id, f] of near(await changes(last))) {
    if (time(f) <= time(moved.get(id) ?? {})) continue;
    for (let k = 0; ; k++) {
      const now = await ask(`files/${id}`), old = moved.get(id), next = shape(f);
      if (same(now, f)) break;
      if (now && !now.deleted && f.deleted && old && !same(now, old)) break; // written to here since: it stays
      if (now && !now.deleted && !f.deleted && !f.dir) { const text = (b) => new TextDecoder().decode(unb64(b || "")); next.data = b64(new TextEncoder().encode(merge3(text(old?.data ?? unpack(now).data), text(f.data), text(unpack(now).data)))); }
      try { await ask("files", { method: "PATCH", body: { [id]: pack(next, (now?.v ?? 0) + 1) } }, "&print=silent"); break; } catch (e) { if (k >= 5) throw e; }
    }
  }
  if (left.size) console.warn("waydocs: ficaram só no Firestore", [...left]);
  return { files: [...moved.values()].filter((f) => !f.deleted && !f.dir).length, left: [...left] };
}
