// The team's files between this page and Firestore (collection `files`, a document per path): what the editor
// wrote goes out, what the others wrote comes in. Two people at one note never write over each other: a
// write first reads the document as it is on the server, always (that someone else is here may not be known yet),
// and joins the two texts
// (`merge3`, from the text both started at). A renamed file's old document says where it went (`to`), so the
// others' editors follow it instead of writing the old name again. What a page still had to send when it was
// closed or reloaded waits in localStorage and goes out on the next visit. A write refused or without a
// connection stays in the queue and is tried again: nothing leaves it before the server has it. Tests: loway/tests/sync.test.mjs.

// ---- joining two texts ---------------------------------------------------------------------------
// what turns `a` into `b`: [{ s, e, t }], a[s..e) becomes t. The longest common subsequence, 32 of its table's cells at a
// time (Hyyrö's bit-parallel one, both read from the end): bit k of row i is 0 where b's letter m - 1 - k adds one to
// what a[i..] and b have in common.
export function hunks(a, b) {
  let p = 0, x = a.length, y = b.length;
  while (p < x && p < y && a[p] === b[p]) p++;
  while (x > p && y > p && a[x - 1] === b[y - 1]) { x--; y--; }
  const n = x - p, m = y - p, w = (m + 31) >>> 5;
  if (!n && !m) return [];
  if (!n || !m || n * m > 4e6) return [{ s: p, e: x, t: b.slice(p, y) }];
  const at = new Map(), rows = new Uint32Array((n + 1) * w).fill(0xffffffff, n * w);
  for (let i = 0; i < n; i++) if (!at.has(a[p + i])) at.set(a[p + i], new Uint32Array(w));
  for (let k = 0; k < m; k++) { const bits = at.get(b[y - 1 - k]); if (bits) bits[k >>> 5] |= 1 << (k & 31); }
  for (let i = n - 1; i >= 0; i--) {
    const bits = at.get(a[p + i]);
    for (let k = 0, carry = 0; k < w; k++) {
      const v = rows[(i + 1) * w + k], sum = v + ((v & bits[k]) >>> 0) + carry;
      carry = sum > 0xffffffff ? 1 : 0; rows[i * w + k] = sum | (v & ~bits[k]);
    }
  }
  const adds = (i, j) => { const k = m - 1 - j; return !(rows[i * w + (k >>> 5)] >>> (k & 31) & 1); };
  const out = [];
  for (let i = 0, j = 0, h = null; i < n || j < m;) {
    if (i < n && j < m && a[p + i] === b[p + j]) { i++; j++; h = null; continue; }
    if (!h) out.push(h = { s: p + i, e: p + i, t: [] });
    if (j < m && (i === n || !adds(i, j))) h.t.push(b[p + j++]); else { i++; h.e++; }
  }
  return out;
}
const meet = (a, b) => (a.s < b.e && b.s < a.e) || (a.s === a.e && b.s === b.e && a.s === b.s) || (a.s === a.e && b.s < a.s && a.s < b.e) || (b.s === b.e && a.s < b.s && b.s < a.e);
function weave(base, mine, theirs, clash) {
  const A = hunks(base, mine), B = hunks(base, theirs), out = [];
  const put = (s, e, list) => { const r = []; let at = s; for (const h of list) { r.push(...base.slice(at, h.s), ...h.t); at = h.e; } return r.concat(base.slice(at, e)); };
  let i = 0, j = 0, at = 0;
  while (i < A.length || j < B.length) {
    const first = !B[j] || (A[i] && (A[i].s < B[j].s || (A[i].s === B[j].s && A[i].e <= B[j].e))) ? A[i] : B[j];
    const span = { s: first.s, e: first.e }, a = [], b = [];
    for (let more = true; more;) {
      more = false;
      const grow = (h, to) => { to.push(h); span.s = Math.min(span.s, h.s); span.e = Math.max(span.e, h.e); more = true; };
      if (A[i] && (A[i] === first || meet(A[i], span) || b.some((h) => meet(A[i], h)))) grow(A[i++], a);
      if (B[j] && (B[j] === first || meet(B[j], span) || a.some((h) => meet(B[j], h)))) grow(B[j++], b);
    }
    out.push(...base.slice(at, span.s));
    const m = put(span.s, span.e, a), t = put(span.s, span.e, b);
    out.push(...(!b.length ? m : !a.length ? t : m.length === t.length && m.every((v, k) => v === t[k]) ? m : clash(base.slice(span.s, span.e), m, t)));
    at = span.e;
  }
  return out.concat(base.slice(at));
}
// letters both changed: two texts put in at one place both stay; of a rewritten piece, mine (theirs when I only took it out)
const letters = (b, m, t) => {
  const M = m.join(""), T = t.join("");
  if (!b.length) return M.startsWith(T) ? m : T.startsWith(M) ? t : [...t, ...m];
  return m.length ? m : t;
};
const lines = (s) => s.match(/[^\n]*\n|[^\n]+$/g) || [];
export function merge3(base, mine, theirs, ok = () => true) {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const by = (clash) => weave(lines(base), lines(mine), lines(theirs), clash).join("");
  const fine = by((b, m, t) => [weave([...b.join("")], [...m.join("")], [...t.join("")], letters).join("")]);
  if (ok(fine)) return fine;
  const coarse = by((b, m) => m);
  return ok(coarse) ? coarse : mine;
}

// whether `b` came from `a`: it still has half of its lines
const akin = (a, b) => { const l = lines(a).map((x) => x.trim()).filter(Boolean), has = new Set(lines(b).map((x) => x.trim())); return l.filter((x) => has.has(x)).length * 2 >= l.length; };

// ---- names -----------------------------------------------------------------------------------------
const parent = (p) => p.slice(0, p.lastIndexOf("/") + 1), name = (p) => p.slice(p.lastIndexOf("/") + 1), ext = (p) => (/\.[^./]+$/.exec(name(p)) || [""])[0].toLowerCase();
const inside = (p) => p.includes("/.quiet/"), isText = (p) => /\.(md|markdown|mdown|mdx|txt|xml|csv|tsv|excalidraw)$/i.test(p) && !inside(p);
// which of the files just gone each new one was: the same words under the same name or in the same folder, or the only two there are
export function renames(gone, made, dataOf) {
  const left = new Set(gone.filter((g) => !inside(g.path) && ext(g.path))), news = made.filter((m) => !inside(m.path)), to = new Map();
  const take = (g, m) => { left.delete(g); to.set(g.path, m.path); };
  for (const same of [(g, m) => name(g.path) === name(m.path), (g, m) => parent(g.path) === parent(m.path)])
    for (const m of news) { if ([...to.values()].includes(m.path)) continue; const g = [...left].filter((g) => ext(g.path) === ext(m.path) && dataOf(g.path) === m.data && same(g, m)); if (g.length === 1) take(g[0], m); }
  const rest = news.filter((m) => ![...to.values()].includes(m.path) && isText(m.path)), lone = [...left].filter((g) => isText(g.path));
  if (rest.length === 1 && lone.length === 1 && ext(rest[0].path) === ext(lone[0].path)) take(lone[0], rest[0]);
  return to;
}

export const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
// the bytes of what a document holds, or null when it is not base64: one like that must not stop the others
export const bytesOf = (data) => { try { return typeof data === "string" ? unb64(data) : null; } catch { return null; } };
const say = (data) => new TextDecoder().decode(unb64(data)), write = (text) => b64(new TextEncoder().encode(text));

// ---- the files --------------------------------------------------------------------------------------
// inbox: what the editor takes at its next look (it calls `push` with what it wrote, then empties it); give(f): one
// more into it, { path, dir, deleted, bytes, from }: `from` renamed to `path`; bytes null: the text it has stays.
// idOf(path): the document's id. prepare(path, bytes): what is stored
// of a picture. tooBig(f): it can't be stored. onSyncing(bool): for the panel. onStuck({ files, error }): what
// could not be sent yet ([{ path, bytes }], none: all is well) and why. store: localStorage. wait: how long after a
// change it goes out, in ms, or a function that says so (`typing`: only words in files the others already have).
/// Why what was typed hasn't gone yet, for the page to say; `calm`: nothing is wrong, it is only waiting its turn.
export function whyStuck(error, online = true) {
  if (error?.code === "aborted") return { calm: true, text: "Muita gente escrevendo agora. Seu texto está na fila e vai sozinho." };
  const text = error?.code === "permission-denied" ? "O servidor recusou a gravação (sem permissão)." : error?.code === "resource-exhausted" ? "O limite diário do banco acabou." : !online ? "Sem conexão com a internet." : "Não foi possível salvar no servidor.";
  return { calm: false, text };
}
export function filesSync({ db, fs, uid, nick, inbox, give, idOf, prepare = async (_, b) => b, max = 700_000, tooBig = () => {}, onSyncing = () => {}, onStuck = () => {}, store = null, valid = () => true, online = () => true, wait = 120, again = 2000 }) {
  const { doc, writeBatch, runTransaction, serverTimestamp } = fs;
  // every path not deleted: a folder deleted (or renamed) here takes what is inside it along, or those files
  // would make the folder again on the next load
  const live = new Set(), sig = new Map(), went = new Map();
  const newest = new Map(); // path -> number of the last push that carries it
  const pending = new Map(), unsent = new Map(); // path -> the edit: waiting for the next batch; not on the server yet
  const disk = new Map(), given = new Map(); // text the editor has, by path; what it was given and has not said it took: { data, from }
  const big = new Map(); // path -> { path, bytes } too big to be stored
  // Two things hold whatever the order the answers come in: a version older than the one last read is never taken
  // (`floor`: path -> its time), and nothing is put over a text still to be sent (`missed`: path -> the change, for then).
  // Where files have versions (loway-notes.js), `vers`: path -> the last one read or written, and an older one is never taken.
  const floor = new Map(), missed = new Map(), heard = new Map(), vers = new Map(); // heard: the time of the last version taken
  let no = 0, queue = Promise.resolve(), timer = null, due = 0, first = true, tries = 0, lost = 0, retry = null, stuck = false, kept = false;
  // what is wrong now, for the page to say; the error of a failed try stays until all has gone
  const tell = (error) => {
    const files = [...(error ? [...unsent.values()].map((e) => e.f).filter((f) => f.bytes && !f.dir) : []), ...big.values()];
    if (!files.length && !error && !stuck) return;
    stuck = !!(files.length || error); onStuck({ files, error: error ?? null });
  };
  const known = (p) => (sig.get(p)?.startsWith("f:") ? sig.get(p).slice(2) : null);
  const where = (p) => { for (let n = 0; n < 8 && went.has(p) && !live.has(p); n++) p = went.get(p); return p; };
  // the edit still to be sent that goes to `p`, under this name or the one it had
  const writing = (p, but = []) => {
    const e = unsent.get(p); if (e && !but.includes(e)) return e;
    if (big.has(p)) return { f: big.get(p) };
    if (isText(p)) for (const e of unsent.values()) if (!but.includes(e) && isText(e.f.path) && where(e.f.path) === p) return e;
    return null;
  };
  const led = new Map(); // the renames handed to the editor, old name -> new: the next one starts from where it was led
  const hand = (f) => {
    took();
    if (f.from) { let at = f.from; for (let n = 0; n < 8 && led.has(at); n++) at = led.get(at); led.delete(f.path); if (at === f.path) delete f.from; else { f.from = at; led.set(at, f.path); } }
    const g = given.get(f.path); if (isText(f.path) && (f.bytes || f.from)) given.set(f.path, { data: f.bytes ? b64(f.bytes) : g?.data ?? null, from: f.from ?? g?.from }); give(f);
  };
  const took = () => { for (const [p, { data, from }] of given) if (!inbox().some((f) => f.path === p)) {
    given.delete(p); const has = data ?? disk.get(from) ?? disk.get(p); if (has != null) disk.set(p, has); if (from) disk.delete(from);
  } };
  const join = (path, base, mine, theirs) => (!isText(path) || mine === theirs ? mine : write(merge3(say(base ?? theirs), say(mine), say(theirs), (t) => valid(path, t))));

  const record = (item) => ({ path: item.path, dir: item.dir, deleted: item.gone, data: item.data, ...(item.gone && item.to ? { to: item.to } : {}), by: nick, byUid: uid, ts: serverTimestamp() });
  const plain = async (items) => { const batch = writeBatch(db); for (const i of items) batch.set(doc(db, "files", i.id), i.sent = record(i)); await batch.commit(); return { done: items, now: new Map() }; };
  // reads what each text is on the server now, and writes the two joined
  const careful = (items) => runTransaction(db, async (tx) => {
    const now = new Map(), look = async (path) => { if (!now.has(path)) { const s = await tx.get(doc(db, "files", await idOf(path))); const d = s.exists() ? s.data() : null; now.set(path, d && !d.deleted && !d.dir && !bytesOf(d.data ?? "") ? null : d); } return now.get(path); };
    const out = new Map(items.map((i) => [i.path, { ...i }]));
    await Promise.all(items.filter((i) => !i.dir && isText(i.path)).map((i) => look(i.path))); // together: a folder renamed is many
    for (const i of items) {
      if (i.dir || !isText(i.path)) continue;
      const there = await look(i.path), alive = there && !there.deleted;
      if (i.gone) {
        // written to meanwhile: those words go where the file went; a deletion left from the last visit gives way to them
        const base = i.base ?? known(i.path), heir = out.get(i.to);
        if (there?.deleted && !heir) { out.delete(i.path); continue; } // gone already: what its mark says of where it went stays
        if (there?.deleted && there.to && heir && there.to !== i.to) {
          // both renamed it: the last name given stays, with what was written under the other
          let to = there.to, d = await look(to);
          for (let n = 0; n < 8 && d?.deleted && d.to; n++) d = await look(to = d.to);
          if (d && !d.deleted && to !== i.to && !out.has(to)) { heir.data = join(heir.path, base, heir.data, d.data); out.set(to, { path: to, dir: false, gone: true, data: "", to: i.to, id: await idOf(to) }); }
          continue;
        }
        if (!alive || base == null || there.data === base) continue;
        if (heir) heir.data = join(heir.path, base, heir.data, there.data); else if (i.late) out.delete(i.path);
        continue;
      }
      const it = out.get(i.path);
      if (there?.deleted && there.to && i.had) {
        // renamed by someone else while it was being written here
        let to = there.to, d = await look(to);
        for (let n = 0; n < 8 && d?.deleted && d.to; n++) d = await look(to = d.to);
        if (d && !d.deleted) { const own = out.get(to); out.delete(i.path); out.set(to, { ...it, path: to, id: await idOf(to), data: join(to, i.base, it.data, own ? own.data : d.data), from: i.path }); }
      } else if (alive && there.data !== i.base && there.data !== it.data) {
        // made on the last visit and, it turns out, written then: what became of it since stands
        if (i.late && !i.had && akin(say(i.data), say(there.data))) it.data = there.data;
        else if (i.had || there.byUid === uid || i.base != null) it.data = join(i.path, i.base, it.data, there.data);
        else {
          // two people made a file of one name: this one takes the next free name
          const e = ext(i.path), stem = i.path.slice(0, i.path.length - e.length); let k = 2, to;
          do to = `${stem} ${k++}${e}`; while ((await look(to)) && !now.get(to).deleted);
          out.delete(i.path); out.set(to, { ...it, path: to, id: await idOf(to), from: i.path, other: there.data });
        }
      }
    }
    for (const i of out.values()) tx.set(doc(db, "files", i.id), i.sent = record(i));
    return { done: [...out.values()], now };
  });

  const drop = (e) => { if (newest.get(e.f.path) === e.no) { newest.delete(e.f.path); unsent.delete(e.f.path); } return true; };
  const send = async (entries) => {
    onSyncing(true);
    const left = new Set(entries); // not on the server yet
    let error = null;
    // no answer either way (the network hangs): said too, and kept for the next visit
    const slowly = setTimeout(() => { keep(); tell(Object.assign(new Error("O servidor não respondeu."), { code: "unavailable" })); }, again * 8);
    try {
      if (!online()) throw Object.assign(new Error("Sem conexão com a internet."), { code: "unavailable" });
      // written under an old name and then under a newer one: one write, from what the first started at
      const last = new Map();
      for (const e of [...entries].sort((x, y) => x.no - y.no)) {
        if (!e.f.bytes || !e.had || !isText(e.f.path)) continue;
        const to = where(e.f.path), was = last.get(to); last.set(to, e);
        if (was) { e.base = was.base; left.delete(was); }
      }
      entries = entries.filter((e) => left.has(e) || !drop(e));
      const items = [], sent = new Set(entries.map((e) => e.f.path)), ready = new Map(), held = new Set();
      for (const e of entries) {
        const { f } = e, bytes = f.bytes && !f.dir ? await Promise.resolve(prepare(f.path, f.bytes)).catch(() => f.bytes) : f.bytes;
        big.delete(f.path);
        if (!bytes || bytes.length <= max) { ready.set(e, bytes); continue; }
        big.set(f.path, f); tooBig(f);
        // A move must not delete the live copy if its replacement cannot be saved.
        if (inside(f.path)) held.add(e.no);
      }
      for (const e of entries) {
        const { f } = e, bytes = ready.get(e);
        // too big, or a newer version of this file is on its way
        if (!ready.has(e) || held.has(e.no) || newest.get(f.path) !== e.no) { left.delete(e); continue; }
        const gone = !f.dir && !bytes, data = bytes && !f.dir ? b64(bytes) : "", s = `${f.dir ? "d" : gone ? "x" : "f"}:${data}`;
        if (sig.get(f.path) === s) { left.delete(e); continue; }
        items.push({ path: f.path, dir: !!f.dir, gone, data, id: await idOf(f.path), base: e.base, had: e.had, late: e.late });
        if (gone) for (const p of [...live]) if (p.startsWith(f.path + "/") && !sent.has(p)) items.push({ path: p, dir: false, gone: true, data: "", id: await idOf(p) });
      }
      const to = renames(items.filter((i) => i.gone && live.has(i.path)), items.filter((i) => !i.gone && !i.dir && !live.has(i.path)), known);
      for (const i of items) if (to.has(i.path)) i.to = to.get(i.path);
      // a rename and what it left behind go together
      const key = (i) => i.to ?? i.path;
      items.sort((a, b) => key(a).localeCompare(key(b)));
      // Firestore takes 500 documents and 10 MiB at a time
      const parts = [[]]; let size = 0;
      for (const i of items) {
        const part = parts.at(-1);
        if (part.length && key(part.at(-1)) !== key(i) && (part.length >= 200 || size + i.data.length > 7e6)) { parts.push([]); size = 0; }
        parts.at(-1).push(i); size += i.data.length;
      }
      for (const part of parts) {
        if (!part.length) continue;
        const both = part.some((x) => !x.dir && isText(x.path));
        let done, now;
        try { ({ done, now } = await (both ? careful(part) : plain(part))); }
        catch (e) { error = e ?? new Error("?"); if (parts.length > 1 && error.code === "invalid-argument") continue; break; } // one that can't be stored holds no other back
        const sentNow = new Set(part.map((x) => x.path));
        for (const e of entries) if (sentNow.has(e.f.path)) left.delete(e);
        // (one only read here may still come in the version read; one written over, not)
        const wrote = new Set(done.map((d) => d.path));
        for (const [p, t] of now) { const ms = t?.ts?.toMillis?.(); if (ms != null) floor.set(p, Math.max(floor.get(p) ?? 0, wrote.has(p) ? ms : ms - 1)); }
        for (const d of done) if (d.sent?.v) vers.set(d.path, Math.max(vers.get(d.path) ?? 0, d.sent.v));
        for (const d of done) {
          const typed = unsent.get(d.path);
          // renamed by someone right after this write, and that came first: it stands (its text is in `missed`)
          if ((heard.get(d.path) ?? 0) > (now.get(d.path)?.ts?.toMillis?.() ?? Infinity)) { if (typed && !entries.includes(typed)) typed.base = part.find((x) => x.path === (d.from ?? d.path))?.data ?? typed.base; continue; }
          sig.set(d.path, `${d.dir ? "d" : d.gone ? "x" : "f"}:${d.data}`);
          if (d.gone) { live.delete(d.path); if (d.to) went.set(d.path, d.to); } else { live.add(d.path); went.delete(d.path); }
          if (d.gone || d.dir || !isText(d.path)) continue;
          const at = d.from ?? d.path, mine = part.find((x) => x.path === at), later = unsent.get(at);
          if (d.from) { live.delete(at); if (d.other) { live.add(at); sig.set(at, "f:" + d.other); } else { sig.set(at, "x:"); went.set(at, d.path); } }
          // typed on, or renamed, since: that one starts from what this one had, and joins what came
          const next = later && !entries.includes(later) ? later : writing(d.path, entries);
          if (next) {
            if (next === later) next.base = mine.data;
            if (d.from && next.f.bytes && next.f.path !== d.path) hand({ path: d.path, dir: false, deleted: false, bytes: null, from: at });
          } else if (d.data !== mine.data || d.from || mine.late) hand({ path: d.path, dir: false, deleted: false, bytes: unb64(d.data), ...(d.from ? { from: at } : {}) });
          if (d.other) hand({ path: at, dir: false, deleted: false, bytes: unb64(d.other) });
        }
      }
    } catch (e) { error = e ?? new Error("?"); }
    clearTimeout(slowly);
    for (const e of entries) {
      if (newest.get(e.f.path) !== e.no) continue;
      // not taken: back in the queue as it was, unless something newer is there
      if (left.has(e)) pending.set(e.f.path, e); else { newest.delete(e.f.path); unsent.delete(e.f.path); }
    }
    // what came for them meanwhile, if it is newer
    const then = [...missed].filter(([p]) => !writing(p)).map(([p, c]) => (missed.delete(p), c));
    if (then.length) snapshot(then);
    // the others got there first, over and over: again in a moment, and only said if it goes on
    const busy = error?.code === "aborted" && ++lost <= 5;
    if (busy) { clearTimeout(retry); retry = setTimeout(drain, again * (0.1 + Math.random() / 2)); keep(); }
    else if (error) {
      console.warn("waydocs: não deu para enviar, tentando de novo", error);
      // a refusal (rules, the day's quota) is asked again at a slower pace
      const slow = ["permission-denied", "resource-exhausted", "invalid-argument", "unauthenticated"].includes(error.code);
      clearTimeout(retry); retry = setTimeout(drain, slow ? again * 30 : Math.min(again * 2 ** tries++, again * 30));
      keep();
    } else { tries = 0; lost = 0; if (kept && !unsent.size) stay(); }
    if (!busy) tell(error ?? (stuck && unsent.size ? new Error("Enviando…") : null));
    if (error || (!pending.size && !newest.size)) onSyncing(false);
  };
  const drain = () => {
    clearTimeout(timer); clearTimeout(retry); timer = retry = null;
    return queue = queue.then(() => { const entries = [...pending.values()]; pending.clear(); return entries.length ? send(entries) : null; });
  };
  const add = (f, more) => { const e = { f, no, ...more }; newest.set(f.path, no); pending.set(f.path, e); unsent.set(f.path, e); };

  // what the editor wrote since its last look: [{ path, dir, bytes }], bytes null for a file gone
  function push(list) {
    no++; took();
    // A device shard can contain older records for unrelated notes. Only publish a restore record alongside
    // the corresponding move or purge.
    const moved = new Set();
    for (const f of list) { const m = /^([^/]+)\/\.quiet\/trash\/([a-f0-9-]{36})(?:\.[^/]+)?$/i.exec(f.path); if (m && !f.path.endsWith(".assets")) moved.add(m[1] + "/" + m[2]); }
    for (const f of list) {
      const r = /^([^/]+)\/\.quiet\/meta\/waydocs-([^/]+)\//.exec(f.path);
      if (r && !moved.has(r[1] + "/" + r[2])) continue;
      const before = unsent.get(f.path), text = isText(f.path);
      // the others' version of it, on its way in, would write over this one: the two are joined as this one is sent
      // (gone or renamed here: neither comes back, under its name or the one they gave it)
      const names = new Set([f.path]);
      if (text) for (const i of inbox()) {
        if (i.from && names.has(i.from)) names.add(i.path);
        if (i.deleted || !names.has(i.path)) continue;
        const g = given.get(i.path); i.bytes = null; if (g) g.data = null;
        if (!f.bytes && i.path !== f.path) { i.deleted = true; given.delete(i.path); }
      }
      if (!f.bytes) big.delete(f.path);
      if (!inbox().some((i) => i.from === f.path)) led.delete(f.path); // a new file of that name
      add(f, { base: !text ? null : before ? before.base : disk.get(f.path) ?? null, had: before ? before.had : live.has(f.path) || disk.has(f.path) });
      if (text) { if (f.bytes) disk.set(f.path, b64(f.bytes)); else disk.delete(f.path); }
    }
    if (!pending.size) return;
    onSyncing(true);
    const pause = typeof wait === "function" ? wait(list.every((f) => f.bytes && isText(f.path) && live.has(f.path))) : wait, at = Date.now() + pause;
    if (!timer || at < due) { clearTimeout(timer); due = at; timer = setTimeout(drain, pause); }
  }

  // what Firestore says changed (an onSnapshot of `files`)
  function snapshot(changes) {
    const come = [], renamed = (c) => { const d = c.doc.data(); return !!(d?.deleted && d.to && typeof d.to === "string"); };
    // (the renamed ones first: they say which edit a text would be put over)
    for (const c of [...changes].sort((a, b) => renamed(b) - renamed(a))) {
      const d = c.doc.data();
      if (!d?.path || typeof d.path !== "string") continue;
      const deleted = !!d.deleted || c.type === "removed", data = deleted || d.dir ? "" : d.data || "", s = `${d.dir ? "d" : deleted ? "x" : "f"}:${data}`;
      if (d.v ? d.v < (vers.get(d.path) ?? 0) : c.type !== "removed" && d.ts?.toMillis && d.ts.toMillis() <= (floor.get(d.path) ?? -1)) continue;
      // one still to go joins this one; a rename is followed at once
      if (!renamed(c) && writing(d.path)) { missed.set(d.path, c); continue; }
      missed.delete(d.path); if (d.ts?.toMillis) heard.set(d.path, d.ts.toMillis());
      if (sig.get(d.path) === s) continue;
      const bytes = deleted || d.dir ? null : bytesOf(data);
      if (!deleted && !d.dir && !bytes) { console.warn("waydocs: arquivo ilegível no servidor, ignorado", d.path); continue; }
      sig.set(d.path, s);
      if (deleted) { live.delete(d.path); if (renamed(c)) went.set(d.path, d.to); } else { live.add(d.path); went.delete(d.path); }
      come.push({ path: d.path, dir: !!d.dir, bytes, deleted });
    }
    // a file that went elsewhere: one move, before the folder it was in goes
    const moves = [], done = new Set();
    for (const f of come) {
      const to = f.deleted ? where(f.path) : f.path;
      if (to === f.path) continue;
      const e = writing(f.path) ?? writing(to);
      // being written to here: it keeps its text, and that write joins the two. Renamed or deleted here: not this one's name any more
      if (e) { done.add(f.path); if (e.f.bytes) moves.push({ path: to, dir: false, deleted: false, bytes: null, from: f.path }); continue; }
      if (!live.has(to) || known(to) == null || done.has(to)) continue;
      done.add(f.path); done.add(to);
      moves.push({ path: to, dir: false, deleted: false, bytes: unb64(known(to)), from: f.path });
    }
    const rest = come.filter((f) => !done.has(f.path));
    for (const f of [...rest.filter((f) => f.dir && !f.deleted), ...moves, ...rest.filter((f) => !(f.dir && !f.deleted))]) hand(f);
    if (first) { first = false; back(); }
  }

  // ---- closing and coming back
  const KEY = `waydocs.unsent.${uid}.`, mine = KEY + Math.random().toString(36).slice(2);
  // everything not on the server yet, kept for the next visit (the browser stops the page before Firestore answers)
  function keep() {
    const all = [...unsent.values()], picture = ({ f }) => f.bytes && !isText(f.path) && !inside(f.path);
    const put = (l) => { const list = l.map((e) => ({ path: e.f.path, ...(e.f.dir ? { dir: true } : {}), data: e.f.bytes && !e.f.dir ? b64(e.f.bytes) : null, base: e.base ?? (e.f.bytes || !isText(e.f.path) ? null : known(e.f.path)), had: e.had })); if (list.length) store?.setItem(mine, JSON.stringify({ at: Date.now(), list })); else store?.removeItem(mine); kept = !!list.length; };
    // (the browser gives some 5 MB: without the pictures if they don't fit)
    try { put(all); } catch { try { put(all.filter((e) => !picture(e))); } catch (e) { console.warn("waydocs: sem espaço para guardar o que falta enviar", e); } }
  }
  const leave = () => { drain(); keep(); }, stay = () => { kept = false; store?.removeItem(mine); };
  function back() {
    if (!store) return;
    const keys = []; for (let i = 0; i < store.length; i++) if (store.key(i).startsWith(KEY)) keys.push(store.key(i));
    no++;
    for (const k of keys) {
      let old = null; try { old = JSON.parse(store.getItem(k)); } catch { /* cut short */ }
      store.removeItem(k);
      if (!old || Date.now() - old.at > 7 * 86_400_000) continue;
      for (const { path, dir, data, base, had } of old.list) {
        if (dir ? live.has(path) : data == null ? !live.has(path) : known(path) === data) continue; // it got there
        add({ path, dir: !!dir, bytes: data == null ? null : unb64(data) }, { base, had, late: true });
      }
    }
    drain();
  }
  return { push, snapshot, leave, stay, where, idle: () => drain() };
}
