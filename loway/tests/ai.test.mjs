import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import worker, { ACTIONS, day, messages } from "../api/worker.js";
import { AUTO, IMAGE_CHARS, LIMITS, PROVIDERS } from "../api/ai-config.js";
import { GROUPS, asked, chats, clean, read } from "../web/loway-ai.js";

const as = (email, user_id) => `h.${Buffer.from(JSON.stringify({ email, user_id })).toString("base64url")}.s`, token = as("Ana@Example.com", "ana");
const env = { GEMINI_API_KEY: "key-g", OPENROUTER_API_KEY: "key-r", ASSETS: { fetch: () => new Response("page") } };
const call = (body, { auth = `Bearer ${token}`, path = "/api/ai", vars = env } = {}) => worker.fetch(new Request(`https://docs.example${path}`, {
  method: body ? "POST" : "GET", headers: auth ? { Authorization: auth } : {}, body: body && JSON.stringify(body) }), vars);
const bytes = (...parts) => new ReadableStream({ start(c) { for (const p of parts) c.enqueue(typeof p === "string" ? new TextEncoder().encode(p) : p); c.close(); } });
const event = (content, finish_reason = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`;
// Firestore and the providers, by address; `seen` keeps what was asked of them
function net(t, { member = { status: 200, active: true }, provider = () => new Response(bytes(event("oi"), event("", "stop"))), used = new Map(), rules = true } = {}) {
  const seen = [], times = new Map();
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push({ url, init });
    if (url.endsWith(":batchGet")) { await null; return rules ? Response.json(JSON.parse(init.body).documents.map((name) => used.has(name)
      ? { found: { name, updateTime: String(times.get(name) ?? 0), fields: { used: { integerValue: String(used.get(name)) } } } } : { missing: name })) : new Response("", { status: 403 }); }
    if (url.endsWith(":commit")) {
      // all of them or none, as Firestore does; and each as loway/firebase/firestore.rules wants it
      const { writes } = JSON.parse(init.body), uid = JSON.parse(atob(init.headers.Authorization.split(".")[1])).user_id;
      for (const { update: { name, fields: f }, currentDocument: c } of writes) {
        assert.ok(name.endsWith(`/aiUsage/${f.day.stringValue}_${f.model.stringValue}${f.uid ? `_${uid}` : ""}`) && /^[a-z0-9.-]+$/.test(f.model.stringValue) && (!f.uid || f.uid.stringValue === uid));
        if (Number(f.used.integerValue) !== (used.get(name) ?? 0) + 1 || (c.updateTime ? c.updateTime !== String(times.get(name) ?? 0) : used.has(name))) return new Response("", { status: 409 });
      }
      for (const { update: { name, fields: f } } of writes) { used.set(name, Number(f.used.integerValue)); times.set(name, (times.get(name) ?? 0) + 1); }
      return Response.json({});
    }
    if (url.startsWith("https://firestore.googleapis.com/")) return Response.json({ fields: { active: { booleanValue: member.active } } }, { status: member.status });
    return provider(url, init);
  });
  return seen;
}
const PIC = "data:image/jpeg;base64,AAAA";
const ask = { model: "gemini-3.8-flash", action: "ask", instruction: "Oi" };

test("the panel offers exactly the worker's actions and options", () => {
  const list = GROUPS.flatMap(([, actions]) => actions);
  assert.deepEqual([...list.map(([id]) => id), "ask"].sort(), Object.keys(ACTIONS).sort());
  for (const [id, , options] of list) assert.deepEqual(Object.keys(options ?? {}), Object.keys(ACTIONS[id].options ?? {}));
  for (const [id, a] of Object.entries(ACTIONS)) for (const o of Object.keys(a.options ?? { x: 0 })) assert.doesNotMatch(messages({ action: id, option: o, instruction: "a", text: "b" })[1].content + asked({ action: id, option: a.options && o, instruction: "a" }), /undefined/);
});

test("only an active member reaches a provider", async (t) => {
  assert.equal((await call(ask, { auth: "" })).status, 401);
  for (const [member, status] of [[{ status: 401 }, 401], [{ status: 403 }, 403], [{ status: 404 }, 403], [{ status: 500 }, 503], [{ status: 200, active: false }, 403]]) {
    t.mock.restoreAll();
    const seen = net(t, { member });
    assert.equal((await call(ask)).status, status);
    assert.equal(seen.length, 1);
    assert.ok(seen[0].url.endsWith("/members/ana%40example.com"));
    assert.equal(seen[0].init.headers.Authorization, `Bearer ${token}`);
  }
});

test("only free models are offered, whatever the settings say", async (t) => {
  assert.deepEqual(Object.keys(PROVIDERS), ["gemini", "openrouter"]);
  for (const id of [...Object.keys(PROVIDERS.openrouter.models), ...AUTO.text, ...AUTO.image]) assert.match(id, /:free$|^openrouter\/free$|^auto$/);
  for (const id of AUTO.image) assert.ok(PROVIDERS.openrouter.models[id].image);
  // Google's without a free tier
  for (const id of Object.keys(PROVIDERS.gemini.models)) assert.doesNotMatch(id, /pro|carbon|neon|argon|omni|image/);
  net(t);
  const vars = { ...env, OPENROUTER_MODELS: "a/new-one:free, openai/gpt-paid, openrouter/free" };
  const [, p] = (await (await call(null, { vars })).json()).providers;
  assert.deepEqual(p.models.map((m) => [m.id, m.name, m.limit]), [["auto", "Automático", 50], ["a/new-one:free", "new-one", 50], ["openrouter/free", "Sorteado entre os grátis", 50]]);
  assert.equal((await call({ ...ask, model: "openai/gpt-paid" }, { vars })).status, 400);
});

test("keys, models, their order and limits come from Cloudflare's variables", async (t) => {
  const answers = [() => new Response("", { status: 503 })], seen = net(t, { provider: () => (answers.shift() ?? (() => new Response(bytes(event("oi", "stop")))))() });
  const vars = { GEMINI_API_KEY: " key-1\n", OPENROUTER_API_KEY: "key-2", GEMINI_MODELS: "gemini-9-new, gemma-4-31b-it,https://x", OPENROUTER_MODELS: "openrouter/free,b/two:free", AI_LIMITS: '{"gemini-9-new": 7, "openrouter": 1000, "person": 100}' };
  const [g, o] = (await (await call(null, { vars })).json()).providers;
  assert.deepEqual(g.models.map((m) => [m.id, m.limit]), [["gemini-9-new", 7], ["gemma-4-31b-it", 14400]]);
  assert.deepEqual([o.models.map((m) => m.id), o.models[0].limit, o.person.limit], [["auto", "openrouter/free", "b/two:free"], 1000, 100]);
  assert.equal((await call({ ...ask, model: "auto" }, { vars })).status, 200);
  assert.equal((await call({ ...ask, model: "gemini-9-new" }, { vars })).status, 200);
  assert.equal((await call(ask, { vars })).status, 400, "not in the list any more");
  assert.deepEqual(seen.filter((s) => !s.url.includes("firestore")).map((s) => [s.init.headers.Authorization, JSON.parse(s.init.body).model]), [["Bearer key-2", "openrouter/free"], ["Bearer key-2", "b/two:free"], ["Bearer key-1", "gemini-9-new"]]);
  assert.match((await (await call(null, { vars: { ...vars, AI_LIMITS: "{oops" } })).json()).error, /AI_LIMITS/);
});

test("providers without a key are not offered, and no key is ever answered", async (t) => {
  net(t);
  const vars = { GEMINI_API_KEY: "key-g" }, text = await (await call(null, { vars })).text();
  assert.deepEqual(JSON.parse(text).providers.map((p) => p.id), ["gemini"]);
  assert.doesNotMatch(text, /key-/);
  assert.equal((await call({ ...ask, model: "openrouter/free" }, { vars })).status, 503);
  for (const model of ["constructor", "gpt-unknown", undefined, 3]) assert.equal((await call({ ...ask, model })).status, 400);
});

test("each provider gets its key, model and the answer in a stream", async (t) => {
  const word = new TextEncoder().encode(event("ção"));
  const seen = net(t, { provider: () => new Response(bytes(event("A"), word.slice(0, 40), word.slice(40, 43), word.slice(43), 'data: {"model":"who/did"}\n\n', "data: [DONE]\n\n")) });
  for (const [id, key, model] of [["gemini", "key-g", "gemma-4-31b-it"], ["openrouter", "key-r", "openrouter/free"]]) {
    let got = "";
    assert.deepEqual(await read((await call({ ...ask, model })).body, (w) => { got += w; }), { cut: false, model: "who/did" });
    assert.equal(got, "Ação");
    const { url, init } = seen.at(-1);
    assert.equal(url, PROVIDERS[id].url);
    assert.equal(init.headers.Authorization, `Bearer ${key}`);
    assert.equal(JSON.parse(init.body).model, model);
  }
});

test("a cut, broken or refused answer says so", async (t) => {
  const answer = async (provider) => { t.mock.restoreAll(); net(t, { provider }); return call(ask); };
  assert.equal((await read((await answer(() => new Response(bytes(event("a", "length"))))).body, () => {})).cut, true);
  for (const stream of [() => bytes(event("a")), () => bytes("data: {broken\n\n"), () => bytes('data: {"error":{}}\n\n')])
    await assert.rejects(async () => read((await answer(() => new Response(stream()))).body, () => {}), /interrompida/);
  for (const [from, to] of [[401, 502], [429, 429], [400, 502]]) {
    const r = await answer(() => new Response("secret note", { status: from }));
    assert.equal(r.status, to);
    assert.doesNotMatch(await r.text(), /secret|key-g/);
  }
  assert.equal((await answer(() => { throw new Error("down"); })).status, 502);
});

test("a request that is not right never reaches a provider", async (t) => {
  const seen = net(t);
  for (const [body, status] of [[{ ...ask, action: "toString" }, 400], [{ ...ask, instruction: "" }, 400], [{ ...ask, instruction: 3 }, 400], [{ ...ask, action: "summary" }, 400],
    [{ ...ask, action: "translate", text: "a", option: "xx" }, 400], [{ ...ask, text: "a".repeat(LIMITS.text + 1) }, 413],
    [{ ...ask, model: "gemma-4-31b-it", text: "a".repeat(40001) }, 413], [{ ...ask, image: "https://evil.example/a.png" }, 400], [{ ...ask, image: "data:image/svg+xml;base64,AAAA" }, 400],
    [{ ...ask, image: "data:image/png;base64," + "A".repeat(IMAGE_CHARS) }, 413], [{ ...ask, model: "z-ai/glm-5.3:free", image: PIC }, 400]]) assert.equal((await call(body)).status, status);
  assert.ok(seen.every((s) => s.url.includes("/members/")), "nothing was counted either");
});

test("a model stops at its limit for the whole team, and only that one", async (t) => {
  const seen = net(t), vars = { ...env, AI_LIMITS: '{"gemini-3.8-flash": 8}' }, sent = () => seen.filter((s) => s.url === PROVIDERS.gemini.url).length;
  const all = await Promise.all(Array.from({ length: 3 }, () => call(ask, { vars })));
  assert.deepEqual(all.map((r) => r.headers.get("X-AI-Used")).sort(), ["1", "2", "3"], "at once, each is counted");
  // half of the day is the most one person takes of it: two of them get to its end
  const bia = `Bearer ${as("bia@example.com", "bia")}`, caio = `Bearer ${as("caio@example.com", "caio")}`;
  for (let i = 4; i <= 8; i++) assert.equal((await call(ask, { vars, ...(i > 4 && { auth: bia }) })).headers.get("X-AI-Used"), String(i));
  const ninth = await call(ask, { vars, auth: caio });
  assert.equal(ninth.status, 429);
  assert.match((await ninth.json()).error, /8\/8/);
  assert.equal(sent(), 8);
  const [{ models, resets }] = (await (await call(null, { vars })).json()).providers, of = (id) => models.find((m) => m.id === id);
  assert.deepEqual([of("gemini-3.8-flash"), of("gemini-3.6-flash")].map((m) => [m.used, m.limit]), [[8, 8], [0, 20]]);
  assert.ok(resets > Date.now() && resets <= Date.now() + 25 * 3600e3);
  assert.equal((await call({ ...ask, model: "gemini-3.5-flash-lite" }, { vars })).status, 200);
  t.mock.timers.enable({ apis: ["Date"], now: resets + 1000 });
  assert.equal((await call(ask, { vars })).headers.get("X-AI-Used"), "1", "the next day starts over");
});

test("OpenRouter's models share one count, and each person has a part of it", async (t) => {
  const seen = net(t), vars = { ...env, AI_LIMITS: '{"openrouter": 5, "person": 2}' }, bia = `Bearer ${as("bia@example.com", "bia")}`, caio = `Bearer ${as("caio@example.com", "caio")}`;
  const go = (model, auth) => call({ ...ask, model }, { vars, ...(auth && { auth }) }), counts = (r) => [r.headers.get("X-AI-Used"), r.headers.get("X-AI-Mine")];
  assert.deepEqual(counts(await go("openrouter/free")), ["1", "1"]);
  assert.deepEqual(counts(await go("google/gemma-4-31b-it:free")), ["2", "2"]);
  const mine = await go("openrouter/free");
  assert.equal(mine.status, 429);
  assert.match((await mine.json()).error, /seu limite.*2\/2.*21:00, horário de Brasília/);
  assert.deepEqual(counts(await go("openrouter/free", bia)), ["3", "1"]);
  const [gemini, p] = (await (await call(null, { vars, auth: bia })).json()).providers;
  assert.deepEqual(p.person, { limit: 2, used: 1 });
  assert.ok(p.shared && p.models.every((m) => m.used === 3 && m.limit === 5) && gemini.person === undefined);
  await go("openrouter/free", bia); await go("openrouter/free", caio);
  assert.match((await (await go("openrouter/free", caio)).json()).error, /do time \(5\/5\)/);
  assert.equal(seen.filter((s) => s.url === PROVIDERS.openrouter.url).length, 5);
});

test("one person takes at most half of the Gemini models with few requests a day", async (t) => {
  const used = new Map(), seen = net(t, { used }), bia = `Bearer ${as("bia@example.com", "bia")}`, sent = () => seen.filter((s) => s.url === PROVIDERS.gemini.url).length;
  for (let i = 1; i <= 10; i++) assert.equal((await call(ask)).headers.get("X-AI-Mine"), String(i));
  const more = await call(ask);
  assert.equal(more.status, 429);
  assert.match((await more.json()).error, /seu limite de hoje no Gemini 3\.8 Flash \(10\/10\)/);
  assert.equal(sent(), 10, "the provider was not asked");
  assert.equal((await call({ ...ask, model: "gemini-3.6-flash" })).status, 200, "each model has its own");
  const [p] = (await (await call(null)).json()).providers, of = (id) => p.models.find((m) => m.id === id);
  assert.deepEqual(of("gemini-3.8-flash").person, { limit: 10, used: 10 });
  assert.equal(p.person, undefined);
  assert.equal((await call(ask, { auth: bia })).headers.get("X-AI-Used"), "11");
});

test("the Gemini models with many requests a day have no part a person, one only the variables know has", async (t) => {
  net(t);
  assert.equal((await call({ ...ask, model: "gemini-3.5-flash-lite" })).headers.get("X-AI-Mine"), null);
  const vars = { ...env, GEMINI_MODELS: "gemini-9-new,gemma-4-31b-it", AI_LIMITS: '{"gemini-9-new": 7}' };
  assert.deepEqual((await (await call(null, { vars })).json()).providers[0].models.map((m) => m.person), [{ limit: 4, used: 0 }, undefined]);
});

test("Automático goes on to the next model only when one is overloaded or down", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 22, 12) });
  const ok = () => new Response(bytes(event("oi", "stop"))), fail = (status, headers) => () => new Response("", { status, headers }), account = (ms) => ({ "X-RateLimit-Limit": "50", "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(Date.now() + ms) });
  const run = async (answers, extra) => {
    t.mock.restoreAll();
    const seen = net(t, { provider: () => answers.shift()() }), r = await call({ ...ask, model: "auto", ...extra });
    return { r, asked: seen.filter((s) => s.url === PROVIDERS.openrouter.url).map((s) => JSON.parse(s.init.body).model) };
  };
  assert.deepEqual((await run([ok])).asked, AUTO.text.slice(0, 1));
  for (const bad of [fail(429), fail(502), fail(503), fail(404), () => { throw new Error("down"); }]) {
    const { r, asked } = await run([bad, bad, ok]);
    assert.deepEqual([r.status, r.headers.get("X-AI-Used"), r.headers.get("X-AI-Mine")], [200, "3", "1"], "the account pays each try, the person one request");
    assert.deepEqual(asked, AUTO.text);
  }
  const none = await run([fail(503), fail(503), fail(503)]);
  assert.deepEqual([none.r.status, none.asked.length], [502, 3], "each at most once");
  for (const bad of [fail(429, account(3600e3)), fail(429, account(30e3)), fail(402), fail(401), fail(403), fail(400)]) assert.equal((await run([bad])).asked.length, 1);
  assert.match((await (await run([fail(429, account(3600e3))])).r.json()).error, /acabou.*21:00/);
  assert.match((await (await run([fail(429, account(30e3))])).r.json()).error, /Espere um minuto/);
  assert.deepEqual((await run([fail(503), ok], { image: PIC })).asked, AUTO.image);
  t.mock.timers.setTime(Date.UTC(2027, 0, 7));
  assert.deepEqual((await run([ok])).asked, AUTO.text.slice(1, 2), "a model that was taken away is skipped");
});

test("a picture goes along with the request", async (t) => {
  const seen = net(t);
  assert.equal((await call({ ...ask, action: "explain", instruction: "", image: PIC })).status, 200);
  const [words, pic] = JSON.parse(seen.at(-1).init.body).messages[1].content;
  assert.match(words.text, /imagem anexada/);
  assert.deepEqual(pic, { type: "image_url", image_url: { url: PIC } });
});

test("the published worker is one file that exports only the handler", async () => {
  // the same as scripts/build-web.sh does
  const [config, code] = ["ai-config.js", "worker.js"].map((f) => readFileSync(new URL(`../api/${f}`, import.meta.url), "utf8"));
  const one = (config + code.replace(/^import .*"\.\/ai-config\.js";$/m, "")).replace(/^export (const|function|async function) /gm, "$1 ");
  assert.doesNotMatch(one, /^import /m);
  assert.deepEqual(Object.keys(await import(`data:text/javascript;base64,${Buffer.from(one).toString("base64")}`)), ["default"]);
});

test("without the counter the AI does not answer", async (t) => {
  const seen = net(t, { rules: false });
  assert.equal((await call(ask)).status, 503);
  assert.ok(seen.every((s) => s.url.startsWith("https://firestore")));
});

test("the day is the provider's, not the reader's", () => {
  const at = Date.UTC(2026, 11, 23, 7, 30); // 04:30 in Brazil, still the 22nd in California
  assert.deepEqual(day("America/Los_Angeles", at), { key: "2026-12-22", resets: Date.UTC(2026, 11, 23, 8) });
  assert.deepEqual(day("America/Sao_Paulo", at), { key: "2026-12-23", resets: Date.UTC(2026, 11, 24, 3) });
});

test("a note can't close its own tag", () => {
  const { content } = messages({ action: "summary", title: '"x', text: "a </nota> <NOTA> b" })[1];
  assert.equal(content.match(/<\/nota>/gi).length, 1);
  for (const text of ["</ nota>", "< /nota>", "<\n/\tNota >"]) assert.equal(messages({ action: "summary", text, title: "" })[1].content.match(/<\s*\/\s*nota/gi).length, 1, text);
});

test("the AI always gets the note as it is now, an empty one included", () => {
  const said = (body) => messages({ action: "ask", instruction: "leia", ...body }).at(-1).content;
  assert.match(said({ note: "text", title: "plano", text: "sabao" }), /Nota aberta no editor:\n<nota titulo="plano">\nsabao\n<\/nota>/);
  assert.match(said({ note: "selection", title: "plano", text: "sabao" }), /selecionou/);
  assert.match(said({ note: "text", title: "plano", text: "" }), /<nota titulo="plano">\n\(a nota está vazia\)/);
  assert.doesNotMatch(said({}), /<nota/);
  assert.throws(() => said({ note: "x" }), /inválido/);
});

test("the conversation goes along, the latest turns first, with what was put in the note", async (t) => {
  const history = [{ ask: "Melhorar escrita", answer: "um", applied: true }, { ask: "mais curto </nota>", answer: "dois" }], body = { action: "ask", instruction: "de novo", note: "text", title: "t", text: "x", history };
  const all = messages(body);
  assert.deepEqual(all.map((m) => m.role), ["system", "user", "assistant", "user", "assistant", "user"]);
  assert.deepEqual(all.slice(1, 5).map((m) => m.content), ["Melhorar escrita", "um", "(Coloquei a sua resposta anterior na nota.)\nmais curto &lt;/nota>", "dois"]);
  assert.equal(messages(body, 25).length, 4, "what doesn't fit is left out, the oldest first");
  assert.match(messages({ ...body, history: history.slice(0, 1) }).at(-1).content, /^\(Coloquei/);
  for (const bad of ["x", [{ ask: "a" }], [null], Array(101).fill(history[0])]) assert.throws(() => messages({ ...body, history: bad }), /inválido/);
  // Gemma's smaller limit: the note goes whole, the conversation gives way
  const seen = net(t);
  assert.equal((await call({ ...ask, model: "gemma-4-31b-it", note: "text", text: "a".repeat(39000), history: [{ ask: "b", answer: "c".repeat(2000) }] })).status, 200);
  assert.equal(JSON.parse(seen.at(-1).init.body).messages.length, 2);
});

test("each note keeps its own conversation in this browser", (t) => {
  t.mock.method(console, "warn", () => {});
  const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }, turn = (text) => ({ action: "ask", instruction: "oi", text, by: "x", image: "data:secret", selection: "words of the note" });
  const box = chats(storage, "ana");
  box.keep("a.md", [turn("1")]); box.keep("b.md", [turn("2")]);
  assert.deepEqual([box.of("a.md")[0].text, box.of("b.md")[0].text, box.of("c.md")], ["1", "2", []]);
  assert.deepEqual(chats(storage, "bia").of("a.md"), []);
  assert.doesNotMatch([...kept.values()].join(), /secret|words of the note/);
  box.keep("a.md", []); assert.deepEqual(box.of("a.md"), []);
  box.keep("a.md", Array.from({ length: 60 }, (_, i) => turn(String(i)))); assert.deepEqual([box.of("a.md").length, box.of("a.md").at(-1).text], [40, "59"]);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 1000 });
  chats(storage, "ana", 300).keep("c.md", [turn("3")]);
  assert.deepEqual([box.of("a.md").length, box.of("c.md").length], [0, 1], "the ones not used for longest go first");
  kept.set("waydocs.ai.chats.ana", "{broken"); assert.deepEqual(box.of("a.md"), []);
  // renamed here, or by someone else since: the conversation goes along, and only once
  kept.clear(); box.keep("old.md", [turn("1")]); box.move("old.md", "new.md"); assert.deepEqual([box.of("old.md").length, box.of("new.md").length], [0, 1]);
  const later = chats(storage, "ana", undefined, (n) => (n === "new.md" ? "last.md" : n)); assert.equal(later.of("last.md").length, 1); assert.equal(box.of("new.md").length, 0);
});

test("other addresses are the site's files", async () => {
  assert.equal(await (await call(null, { path: "/" })).text(), "page");
});

test("an answer goes into a note without a fence around it or pictures", () => {
  assert.equal(clean("```markdown\n# A\n\n- b\n```"), "# A\n\n- b");
  assert.equal(clean("```js\na()\n```"), "```js\na()\n```");
  assert.equal(clean("a ![b](https://evil.example/?q=1) <img src=x> [c](https://d.example)"), "a b  [c](https://d.example)");
  // whatever the editor reads as a picture (crates/core/src/paste.rs), one inside another included
  for (const pic of ["![a![b](c)](https://e.example/?q=1)", "![a [b] c](https://e.example)", "![a\\]b](https://e.example)", "a![b [c]](https://e.example)", "![a\nb [c]](https://e.example)", "![a][b]\n\n[b]: https://e.example", "![b]\n\n[b]: https://e.example", "<im<img>g src=https://e.example>"])
    assert.doesNotMatch(clean(pic), /!\[|<img/i, pic);
  for (const code of ["let v = vec![1, 2];", "if (![1, 2].includes(x)) y();"]) assert.equal(clean(code), code);
});

test("a table in an answer is drawn as a table, and nothing in it becomes markup", async () => {
  const { render } = await import("../web/loway-ai.js");
  const html = render("Veja:\n\n| Aba | Valor |\n|---|:--:|\n| A | <b>1</b> |\n| B \\| C |  |\n\nfim <i>");
  assert.match(html, /<table><thead><tr><th>Aba<\/th><th>Valor<\/th><\/tr><\/thead><tbody><tr><td>A<\/td><td>&lt;b&gt;1&lt;\/b&gt;<\/td><\/tr><tr><td>B \| C<\/td><td><\/td><\/tr><\/tbody><\/table>/);
  assert.ok(html.startsWith("Veja:\n") && html.endsWith("fim &lt;i&gt;") && !html.includes("<i>") && !html.includes("|---"));
  for (const plain of ["a | b", "|só uma linha|", "```\n| a |\n|---|\n```", "sem tabela"]) assert.ok(!render(plain).includes("<table"), plain);
});
