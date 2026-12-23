// Two or three people on the same files, over a small Firestore: node --test loway/tests/sync.test.mjs
import test from "node:test"; import assert from "node:assert/strict";
import { filesSync, hunks, merge3, renames, b64 } from "../web/loway-sync.js";

const bytes = (s) => new TextEncoder().encode(s), text = (b) => new TextDecoder().decode(b), idOf = async (p) => "id:" + p;
let clock = 0;
/** `wait`: each page hears of a write, and the writer of its own, after a while of its own, as over the network */
function server(wait = null) {
  if (globalThis.NOTES) return globalThis.NOTES(wait); // notes.test.mjs: the same tests over the other database
  const docs = new Map(), pages = new Set(), heard = new Map(); let turn = Promise.resolve();
  const tell = (ids) => { for (const p of pages) { const c = [...ids].map((id) => { const d = docs.get(id); return { type: "modified", doc: { data: () => d } }; }); if (!wait) p(c); else heard.set(p, (heard.get(p) ?? Promise.resolve()).then(wait).then(() => { if (pages.has(p)) p(c); })); } };
  const fs = { doc: (_, __, id) => id, serverTimestamp: () => { const n = ++clock; return { toMillis: () => n }; },
    writeBatch: () => { const l = []; return { set: (id, d) => l.push([id, d]), commit: async () => { await 0; for (const [id, d] of l) docs.set(id, d); tell(new Set(l.map(([id]) => id))); } }; },
    runTransaction: (_, f) => { const p = turn = turn.catch(() => {}).then(async () => { if (s.refuse) throw Object.assign(new Error("x"), { code: "unavailable" }); const l = []; const r = await f({ get: async (id) => ({ exists: () => docs.has(id), data: () => docs.get(id) }), set: (id, d) => l.push([id, d]) }); for (const [id, d] of l) docs.set(id, d); tell(new Set(l.map(([id]) => id))); return r; }); return wait ? p.then(async (r) => { await wait(); return r; }) : p; } };
  const live = () => Object.fromEntries([...docs.values()].filter((d) => !d.deleted && !d.dir).map((d) => [d.path, text(Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0)))]).sort());
  const s = { docs, pages, fs, live }; return s;
}
function memory() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), key: (i) => [...m.keys()][i], get length() { return m.size; } }; }
/** A page: `files` is the editor's disk, taken from and written to as src/app/loway.rs does. */
function person(s, uid, { store = memory(), wait = 0 } = {}) {
  let me = null; const inbox = [], files = new Map(), moves = [];
  const y = filesSync({ db: 0, fs: s.fs, uid, nick: uid, inbox: () => inbox, give: (f) => inbox.push(f), idOf, store, wait, again: 5, online: () => s.online !== false, onStuck: (x) => me?.said.push(x) });
  const see = (c) => y.snapshot(c);
  me = { files, moves, store, said: [], y, closed: false,
    take() { for (const f of inbox.splice(0)) { if (f.from) { moves.push([f.from, f.path]); if (files.has(f.from) && !files.has(f.path)) files.set(f.path, files.get(f.from)); files.delete(f.from); } if (f.deleted) files.delete(f.path); else if (!f.dir && f.bytes) files.set(f.path, text(f.bytes)); } },
    write(o) { y.push(Object.entries(o).map(([path, t]) => { t == null ? files.delete(path) : files.set(path, t); return { path, dir: false, bytes: t == null ? null : bytes(t) }; })); },
    async rest(ms = 2) { for (let i = 0; i < 5; i++) { await new Promise((r) => setTimeout(r, ms)); await y.idle(); } me.take(); },
    close() { y.leave(); s.pages.delete(see); } };
  s.pages.add(see);
  see([...s.docs.values()].map((d) => ({ type: "added", doc: { data: () => d } }))); me.take();
  return me;
}
const all = async (...p) => { for (let i = 0; i < 3; i++) for (const x of p) await x.rest(); }, slowly = async (...p) => { for (let i = 0; i < 3; i++) for (const x of p) await x.rest(12); };

test("two texts joined", () => {
  const b = "um\ndois\ntres\n";
  assert.equal(merge3(b, "um!\ndois\ntres\n", "um\ndois\ntres\nquatro\n"), "um!\ndois\ntres\nquatro\n");
  assert.equal(merge3("Uma frase aqui.\n", "Uma frase longa aqui.\n", "Uma frase aqui. E outra.\n"), "Uma frase longa aqui. E outra.\n");
  assert.equal(merge3("a\n", "a\nmeu\n", "a\ndela\n").split("\n").sort().join(), ",a,dela,meu");
  assert.equal(merge3("abc", "abcd", "abcde"), "abcde");
  assert.equal(merge3("", "x", "y"), "yx");
  assert.equal(merge3("a b", "x b", "a y", () => false), "x b");
});
test("joining never fails, and one side alone is taken as it is", () => {
  let n = 7; const r = (k) => (n = (n * 1103515245 + 12345) % 2147483648) % k, word = () => ["a", "b", "c", "\n", " ", "é"][r(6)];
  const edit = (s) => { const c = [...s]; for (let i = r(4); i >= 0; i--) c.splice(r(c.length + 1), r(3), ...Array.from({ length: r(4) }, word)); return c.join(""); };
  for (let i = 0; i < 3000; i++) { const b = Array.from({ length: r(40) }, word).join(""), m = edit(b), t = edit(b); assert.equal(merge3(b, m, b), m); assert.equal(merge3(b, b, t), t); assert.equal(merge3(b, m, m), m); assert.equal(typeof merge3(b, m, t), "string"); }
});
test("the differences are the ones a whole table of common lengths gives", () => {
  // the table hunks() no longer keeps: too slow with long texts
  const plain = (a, b) => {
    const n = a.length, m = b.length, lcs = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0)), out = [];
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    for (let i = 0, j = 0, h = null; i < n || j < m;) {
      if (i < n && j < m && a[i] === b[j]) { i++; j++; h = null; continue; }
      if (!h) out.push(h = { s: i, e: i, t: [] });
      if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) h.t.push(b[j++]); else { i++; h.e++; }
    }
    return out;
  };
  let seed = 7; const r = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let k = 0; k < 1500; k++) {
    // different at both ends, so hunks() trims nothing and the two walk the same table
    const some = (n, c) => Array.from({ length: r(n) }, () => c[r(c.length)]), c = "abcdefgh".slice(0, 1 + r(8)), n = k % 10 ? 40 : 200;
    const a = ["<", ...some(n, c), "("], b = [">", ...some(n, c), ")"];
    assert.deepEqual(hunks(a, b), plain(a, b));
  }
});

test("long paragraphs two people rewrote are joined without stopping the page", () => {
  const w = "casa nota time ideia texto plano dado linha ".split(" "), text = (k) => Array.from({ length: 50 }, (_, i) => `same ${i}\n` + Array.from({ length: 300 }, (_, j) => w[(j * k + i + (j * j % 7)) % 8]).join(" ") + "\n").join(""), at = performance.now();
  merge3(text(3), text(5), text(7));
  assert.ok(performance.now() - at < 700, `${Math.round(performance.now() - at)} ms`);
});

test("which file a new one was", () => {
  const data = { "W/a.md": "1", "W/b.md": "2", "W/P/c.md": "3", "W/P/d.png": "4" }, of = (p) => data[p];
  const g = (...p) => p.map((path) => ({ path })), m = (o) => Object.entries(o).map(([path, data]) => ({ path, data }));
  assert.deepEqual([...renames(g("W/a.md"), m({ "W/z.md": "9" }), of)], [["W/a.md", "W/z.md"]]);
  assert.deepEqual([...renames(g("W/P", "W/P/c.md", "W/P/d.png"), m({ "W/Q/c.md": "3", "W/Q/d.png": "4" }), of)], [["W/P/c.md", "W/Q/c.md"], ["W/P/d.png", "W/Q/d.png"]]);
  assert.equal(renames(g("W/a.md"), m({ "W/.quiet/trash/x.md": "1" }), of).size, 0);
  assert.equal(renames(g("W/a.md", "W/b.md"), m({ "W/z.md": "9" }), of).size, 0);
});
test("a note renamed while someone else writes in it stays one note, with both texts", async () => {
  const s = server(), ana = person(s, "ana"); ana.write({ "W/Teste.md": "um\ndois\n" }); await ana.rest();
  const bia = person(s, "bia"); assert.equal(bia.files.get("W/Teste.md"), "um\ndois\n");
  ana.write({ "W/Teste.md": null, "W/Kit.md": "um\ndois\n" }); bia.write({ "W/Teste.md": "um\ndois bia\n" });
  await all(ana, bia);
  assert.deepEqual(s.live(), { "W/Kit.md": "um\ndois bia\n" });
  assert.deepEqual([...ana.files], [...bia.files]); assert.deepEqual(bia.moves[0], ["W/Teste.md", "W/Kit.md"]);
  // and the other way round: hers got there first
  bia.write({ "W/Kit.md": "um\ndois bia mais\n" }); ana.write({ "W/Kit.md": null, "W/Kit 3.md": "um ana\ndois bia\n" });
  await all(bia, ana);
  assert.deepEqual(s.live(), { "W/Kit 3.md": "um ana\ndois bia mais\n" });
});
test("both typing in one note keep every word", async () => {
  const s = server(), ana = person(s, "ana"); ana.write({ "W/n.md": "A: \n\nB: \n" }); await ana.rest(); const bia = person(s, "bia");
  for (let i = 0; i < 12; i++) {
    ana.take(); ana.write({ "W/n.md": ana.files.get("W/n.md").replace(/(A:.*)/, `$1a${i} `) });
    bia.take(); bia.write({ "W/n.md": bia.files.get("W/n.md").replace(/(B:.*)/, `$1b${i} `) });
    if (i % 3 === 0) await new Promise((r) => setTimeout(r, 1));
  }
  await all(ana, bia);
  const t = s.live()["W/n.md"]; for (let i = 0; i < 12; i++) { assert.ok(t.includes(`a${i} `), t); assert.ok(t.includes(`b${i} `), t); }
  assert.equal(ana.files.get("W/n.md"), t); assert.equal(bia.files.get("W/n.md"), t);
});
test("two new notes of one name are two notes", async () => {
  const s = server(), ana = person(s, "ana"), bia = person(s, "bia");
  ana.write({ "W/Sem título.xml": "<p>ana</p>" }); bia.write({ "W/Sem título.xml": "<p>bia</p>" }); await all(ana, bia);
  assert.deepEqual(s.live(), { "W/Sem título 2.xml": "<p>bia</p>", "W/Sem título.xml": "<p>ana</p>" });
  assert.deepEqual([...ana.files].sort(), [...bia.files].sort());
});
test("a name used again after a rename is a new note", async () => {
  const s = server(), ana = person(s, "ana"), bia = person(s, "bia");
  ana.write({ "W/Sem título.md": "1" }); await all(ana, bia); ana.write({ "W/Sem título.md": null, "W/Kit.md": "1" }); await all(ana, bia);
  bia.write({ "W/Sem título.md": "2" }); await all(ana, bia); bia.write({ "W/Sem título.md": "2 e mais" }); await all(ana, bia);
  assert.deepEqual(s.live(), { "W/Kit.md": "1", "W/Sem título.md": "2 e mais" }); assert.deepEqual([...ana.files].sort(), [...bia.files].sort());
});
test("what was typed just before F5 is there after it, once", async () => {
  const s = server(), ana = person(s, "ana"), bia = person(s, "bia"); ana.write({ "W/n.md": "um\ndois\n" }); await all(ana, bia);
  s.fs.runTransaction = ((f) => (...a) => (s.stop ? new Promise(() => {}) : f(...a)))(s.fs.runTransaction);
  // the page goes before Firestore answers
  s.stop = true; const gone = person(s, "ana", { store: ana.store }); ana.close(); gone.write({ "W/n.md": null, "W/Kit.md": "um ana\ndois\n" }); gone.close(); s.stop = false;
  bia.write({ "W/n.md": "um\ndois bia\n" }); await bia.rest();
  const again = person(s, "ana", { store: ana.store }); await all(again, bia);
  assert.deepEqual(s.live(), { "W/Kit.md": "um ana\ndois bia\n" }); assert.equal(ana.store.length, 0);
  assert.deepEqual([...again.files], [...bia.files]);
});
test("a write refused stays in the queue, is said, and goes without another key typed", async () => {
  const s = server(), ana = person(s, "ana"), bia = person(s, "bia"); console.warn = () => {};
  ana.write({ "W/n.md": "| A | B |\n" }); await all(ana, bia);
  s.refuse = true;
  ana.write({ "W/n.md": "| A | Edit |\n" }); await new Promise((r) => setTimeout(r, 3)); await ana.y.idle();
  assert.equal(s.live()["W/n.md"], "| A | B |\n"); assert.equal(ana.said.at(-1).files[0].path, "W/n.md"); assert.equal(ana.store.length, 1);
  s.refuse = false; bia.write({ "W/n.md": "| Bia | B |\n" }); await bia.rest();
  await new Promise((r) => setTimeout(r, 60)); await all(ana, bia);
  assert.deepEqual(s.live(), { "W/n.md": "| Bia | Edit |\n" }); assert.equal(ana.files.get("W/n.md"), bia.files.get("W/n.md"));
  assert.deepEqual(ana.said.at(-1), { files: [], error: null }); assert.equal(ana.store.length, 0);
});
test("without a connection nothing is written over when it comes back", async () => {
  const s = server(), ana = person(s, "ana"), bia = person(s, "bia");
  ana.write({ "W/n.md": "um\ndois\n" }); await all(ana, bia); s.online = false; s.pages.clear(); ana.write({ "W/n.md": "um ana\ndois\n" }); await ana.rest(); s.online = true;
  bia.write({ "W/n.md": "um\ndois bia\n" }); await bia.rest(); await new Promise((r) => setTimeout(r, 60)); await ana.rest();
  assert.deepEqual(s.live(), { "W/n.md": "um ana\ndois bia\n" });
});
test("a file too big holds nothing else back", async () => {
  const s = server(), ana = person(s, "ana"); ana.write({ "W/g.md": "x".repeat(700_001), "W/p.md": "1" }); await ana.rest();
  assert.deepEqual(s.live(), { "W/p.md": "1" }); assert.equal(ana.said.at(-1).files[0].path, "W/g.md");
  ana.write({ "W/g.md": "menor" }); await ana.rest(); assert.equal(s.live()["W/g.md"], "menor"); assert.deepEqual(ana.said.at(-1).files, []);
});
for (const slow of [false, true]) test("typing and renaming at any moment: one note, every word" + (slow ? ", over a network" : ""), async () => {
  let n = 0; const r = (k) => { n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff; return (n >>> 12) % k; }, pause = () => new Promise((f) => setTimeout(f, r(4))), wait = () => new Promise((f) => setTimeout(f, r(2) ? 0 : r(8)));
  for (let round = 0; round < 12; round++) { n = 11 + round * 7919;
    const s = server(slow ? wait : null), ana = person(s, "ana"); ana.write({ "W/N.md": "A:\n\nB:\n" }); await ana.rest(slow ? 12 : 2); const bia = person(s, "bia"), said = [];
    for (let i = 0; i < 10; i++) {
      const [p, k] = r(2) ? [ana, "A"] : [bia, "B"], path = [...p.files.keys()][0], was = p.files.get(path);
      assert.equal(p.files.size, 1, JSON.stringify([...p.files]));
      if (k === "A" && r(3) === 0) p.write({ [path]: null, [`W/N${round}-${i}.md`]: was });
      else { said.push(k + i + "."); p.write({ [path]: was.replace(k + ":", k + ":" + k + i + ".") }); }
      if (r(2)) await pause(); if (r(2)) ana.take(); if (r(2)) bia.take();
    }
    await (slow ? slowly : all)(ana, bia, ana, bia); const l = s.live();
    assert.equal(Object.keys(l).length, 1, round + JSON.stringify(l)); const t = Object.values(l)[0]; for (const w of said) assert.ok(t.includes(w), round + " " + w + " " + t);
    assert.deepEqual(Object.fromEntries(ana.files), l); assert.deepEqual(Object.fromEntries(bia.files), l);
  }
});
test("two cells of one table written at once, before either knows of the other", async () => {
  const s = server(), ana = person(s, "ana"); ana.write({ "W/Test.md": "| A | B |\n" }); await ana.rest(); const bia = person(s, "bia");
  ana.write({ "W/Test.md": "| NEW | B |\n" }); bia.write({ "W/Test.md": "| A | XYZ |\n" }); await all(ana, bia);
  assert.deepEqual(s.live(), { "W/Test.md": "| NEW | XYZ |\n" }); assert.deepEqual([...ana.files], [...bia.files]); assert.equal(ana.files.get("W/Test.md"), "| NEW | XYZ |\n");
});
test("a write reads what it writes once, a picture nothing; and a deletion is a deletion", { skip: globalThis.NOTES && "counts Firestore's reads" }, async () => {
  const s = server(); let reads = 0; const run = s.fs.runTransaction; s.fs.runTransaction = (db, f) => run(db, (tx) => f({ ...tx, get: (id) => { reads++; return tx.get(id); } }));
  const ana = person(s, "ana"); ana.write({ "W/n.md": "1" }); await ana.rest(); ana.write({ "W/n.md": "2" }); await ana.rest(); assert.equal(reads, 2);
  ana.write({ "W/p.png": "x" }); await ana.rest(); assert.equal(reads, 2);
  ana.write({ "W/n.md": null, "W/p.png": null }); await ana.rest(); assert.deepEqual(s.live(), {}); assert.equal(s.docs.get("id:W/n.md").to, undefined);
});
test("a version older than the one written over does not come back", async () => {
  const s = server(), ana = person(s, "ana"); ana.write({ "W/a.md": "1\n" }); await ana.rest(); const old = s.docs.get("id:W/a.md");
  ana.write({ "W/a.md": null, "W/b.md": "1\n" }); await ana.rest(); ana.y.snapshot([{ type: "modified", doc: { data: () => old } }]); ana.take();
  assert.deepEqual([...ana.files], [["W/b.md", "1\n"]]);
});
test("a note deleted right before the page goes takes its copy to the trash, and a picture is not lost", async () => {
  const s = server(), store = memory(); let ana = person(s, "ana", { store }); ana.write({ "W/n.md": "texto\n" }); await ana.rest();
  const id = "12345678-1234-1234-1234-123456789012";
  ana.write({ "W/n.md": null, [`W/.quiet/trash/${id}.md`]: "texto\n", "W/foto.png": "png" }); s.fs.runTransaction = () => new Promise(() => {}); s.fs.writeBatch = () => ({ set() {}, commit: () => new Promise(() => {}) }); ana.close();
  const back = server(); back.docs.set("id:W/n.md", s.docs.get("id:W/n.md")); ana = person(back, "ana", { store }); await ana.rest();
  assert.deepEqual(back.live(), { [`W/.quiet/trash/${id}.md`]: "texto\n", "W/foto.png": "png" });
});
test("a folder renamed moves what is in it", async () => {
  const s = server(), ana = person(s, "ana"); ana.write({ "W/P/a.md": "1", "W/P/b.md": "2" }); await ana.rest(); const bia = person(s, "bia");
  ana.write({ "W/P": null, "W/Q/a.md": "1", "W/Q/b.md": "2" }); await all(ana, bia);
  assert.deepEqual(s.live(), { "W/Q/a.md": "1", "W/Q/b.md": "2" }); assert.deepEqual(bia.moves.sort(), [["W/P/a.md", "W/Q/a.md"], ["W/P/b.md", "W/Q/b.md"]]);
});
test("typing may wait, and a new or a deleted file doesn't: what waited goes with it", async () => {
  const s = server(), asked = [], ana = person(s, "ana", { wait: (typing) => (asked.push(typing), typing ? 60_000 : 0) }), soon = () => new Promise((r) => setTimeout(r, 30));
  ana.write({ "W/n.md": "um\n" }); await soon(); assert.deepEqual(s.live(), { "W/n.md": "um\n" });
  ana.write({ "W/n.md": "um dois\n" }); await soon(); assert.deepEqual(s.live(), { "W/n.md": "um\n" });
  ana.write({ "W/m.md": "outra\n" }); await soon(); assert.deepEqual(s.live(), { "W/m.md": "outra\n", "W/n.md": "um dois\n" });
  ana.write({ "W/n.md": "um dois tres\n" }); ana.close(); await soon(); assert.equal(s.live()["W/n.md"], "um dois tres\n"); assert.deepEqual(asked, [false, true, false, true]);
});
test("a file that can't be read holds no other back, and the next edit of it repairs it", async () => {
  for (const data of [12345, "%%%", { a: 1 }]) {
    const s = server(), ana = person(s, "ana"); ana.write({ "W/a.md": "um\n", "W/b.md": "boa\n" }); await ana.rest();
    s.docs.set("id:W/a.md", { ...s.docs.get("id:W/a.md"), data }); s.docs.set("x", { path: 7, data: "" });
    const bia = person(s, "bia"); assert.deepEqual([...bia.files], [["W/b.md", "boa\n"]]);
    ana.y.snapshot([...s.docs.values()].map((d) => ({ type: "modified", doc: { data: () => d } }))); ana.take(); assert.equal(ana.files.get("W/a.md"), "um\n");
    ana.write({ "W/a.md": "um\ndois\n" }); await all(ana, bia); assert.equal(s.live()["W/a.md"], "um\ndois\n"); assert.equal(bia.files.get("W/a.md"), "um\ndois\n");
  }
});
test("no document's id goes into the page's HTML as it is", async () => {
  const { readFileSync, readdirSync } = await import("node:fs"), web = new URL("../web/", import.meta.url);
  for (const f of readdirSync(web).filter((n) => n.endsWith(".js"))) assert.doesNotMatch(readFileSync(new URL(f, web), "utf8"), /="\$\{\w+\.(?:id|uid)\}"/, f);
});

test("waiting for its turn is said calmly; what is wrong is not", async () => {
  const { whyStuck } = await import("../web/loway-sync.js");
  assert.deepEqual(whyStuck({ code: "aborted" }), { calm: true, text: "Muita gente escrevendo agora. Seu texto está na fila e vai sozinho." });
  for (const [error, online, said] of [[{ code: "permission-denied" }, true, /sem permissão/], [{ code: "resource-exhausted" }, true, /limite diário/], [null, false, /Sem conexão/], [{ code: "unavailable" }, true, /Não foi possível/]]) {
    const why = whyStuck(error, online); assert.equal(why.calm, false); assert.match(why.text, said);
  }
});
