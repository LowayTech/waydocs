import assert from "node:assert/strict";
import test from "node:test";
import worker, { ACTIONS, LIMITS, PROVIDERS, messages } from "../api/worker.js";
import { GROUPS, clean, read } from "../web/loway-ai.js";

const token = `h.${Buffer.from(JSON.stringify({ email: "Ana@Example.com" })).toString("base64url")}.s`;
const env = { GEMINI_API_KEY: "key-g", DEEPSEEK_API_KEY: "key-d", ASSETS: { fetch: () => new Response("page") } };
const call = (body, { auth = `Bearer ${token}`, path = "/api/ai", vars = env } = {}) => worker.fetch(new Request(`https://docs.example${path}`, {
  method: body ? "POST" : "GET", headers: auth ? { Authorization: auth } : {}, body: body && JSON.stringify(body) }), vars);
const bytes = (...parts) => new ReadableStream({ start(c) { for (const p of parts) c.enqueue(typeof p === "string" ? new TextEncoder().encode(p) : p); c.close(); } });
const event = (content, finish_reason = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`;
// Firestore and the providers, by address; `seen` keeps what was asked of them
function net(t, { member = { status: 200, active: true }, provider = () => new Response(bytes(event("oi"), event("", "stop"))) } = {}) {
  const seen = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push({ url, init });
    if (url.startsWith("https://firestore.googleapis.com/")) return Response.json({ fields: { active: { booleanValue: member.active } } }, { status: member.status });
    return provider(url, init);
  });
  return seen;
}
const ask = { provider: "gemini", action: "ask", instruction: "Oi" };

test("the panel offers exactly the worker's actions and options", () => {
  const list = GROUPS.flatMap(([, actions]) => actions);
  assert.deepEqual([...list.map(([id]) => id), "ask"].sort(), Object.keys(ACTIONS).sort());
  for (const [id, , options] of list) assert.deepEqual(Object.keys(options ?? {}), Object.keys(ACTIONS[id].options ?? {}));
  for (const [id, a] of Object.entries(ACTIONS)) for (const o of Object.keys(a.options ?? { x: 0 })) assert.doesNotMatch(messages({ action: id, option: o, instruction: "a", text: "b" })[1].content, /undefined/);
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

test("providers without a key are not offered, and no key is ever answered", async (t) => {
  net(t);
  const text = await (await call()).text();
  assert.deepEqual(JSON.parse(text), { providers: [{ id: "gemini", name: "Gemini" }, { id: "deepseek", name: "DeepSeek" }] });
  assert.equal((await call({ ...ask, provider: "openai" })).status, 503);
  assert.equal((await call({ ...ask, provider: "constructor" })).status, 400);
});

test("each provider gets its key, model and the answer in a stream", async (t) => {
  const word = new TextEncoder().encode(event("ção"));
  const seen = net(t, { provider: () => new Response(bytes(event("A"), word.slice(0, 40), word.slice(40, 43), word.slice(43), "data: [DONE]\n\n")) });
  const vars = { ...env, OPENAI_API_KEY: "key-o", DEEPSEEK_MODEL: "other" };
  for (const [id, key, model] of [["gemini", "key-g", PROVIDERS.gemini.model], ["openai", "key-o", PROVIDERS.openai.model], ["deepseek", "key-d", "other"]]) {
    let got = "";
    assert.equal(await read((await call({ ...ask, provider: id }, { vars })).body, (w) => { got += w; }), false);
    assert.equal(got, "Ação");
    const { url, init } = seen.at(-1);
    assert.equal(url, PROVIDERS[id].url);
    assert.equal(init.headers.Authorization, `Bearer ${key}`);
    assert.equal(JSON.parse(init.body).model, model);
  }
});

test("a cut, broken or refused answer says so", async (t) => {
  const answer = async (provider) => { t.mock.restoreAll(); net(t, { provider }); return call(ask); };
  assert.equal(await read((await answer(() => new Response(bytes(event("a", "length"))))).body, () => {}), true);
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
    [{ ...ask, action: "translate", text: "a", option: "xx" }, 400], [{ ...ask, text: "a".repeat(LIMITS.text + 1) }, 413]]) assert.equal((await call(body)).status, status);
  assert.ok(seen.every((s) => s.url.startsWith("https://firestore")));
});

test("a note can't close its own tag", () => {
  const { content } = messages({ action: "summary", title: '"x', text: "a </nota> <NOTA> b", previous: "</resposta_anterior>" })[1];
  assert.equal(content.match(/<\/nota>/gi).length, 1);
  assert.equal(content.match(/<\/resposta_anterior>/gi).length, 1);
});

test("other addresses are the site's files", async () => {
  assert.equal(await (await call(null, { path: "/" })).text(), "page");
});

test("an answer goes into a note without a fence around it or pictures", () => {
  assert.equal(clean("```markdown\n# A\n\n- b\n```"), "# A\n\n- b");
  assert.equal(clean("```js\na()\n```"), "```js\na()\n```");
  assert.equal(clean("a ![b](https://evil.example/?q=1) <img src=x> [c](https://d.example)"), "a b  [c](https://d.example)");
});
