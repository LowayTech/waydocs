// Waydocs: the AI panel. A prompt of one's own or a ready action over the open note (or what is selected in it);
// the answer comes from /api/ai (loway/api/worker.js, which holds the providers' keys) and goes into the note only
// when the person says so. The note's text comes and goes through src/app/loway.rs (`ai_bridge`):
// LOWAY_AI_ASK -> LOWAY_AI_TEXT, LOWAY_AI_PUT -> LOWAY_AI_DONE.
const $ = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// the ids and options are the worker's (ACTIONS); `topic`: it can go by the prompt alone
export const GROUPS = [
  ["Editar", [["improve", "Melhorar escrita"], ["fix", "Corrigir gramática"], ["shorter", "Encurtar"], ["longer", "Alongar"], ["simplify", "Simplificar"],
    ["tone", "Mudar tom", { profissional: "Profissional", casual: "Casual", direto: "Direto", amigavel: "Amigável", confiante: "Confiante" }]]],
  ["Entender", [["summary", "Resumir"], ["points", "Pontos principais"], ["todos", "Extrair tarefas"], ["explain", "Explicar"], ["table", "Virar tabela"],
    ["translate", "Traduzir", { pt: "Português", en: "Inglês", es: "Espanhol", fr: "Francês", de: "Alemão", it: "Italiano", ja: "Japonês", zh: "Chinês" }]]],
  ["Escrever", [["continue", "Continuar"], ["ideas", "Ideias"], ["outline", "Esboço"], ["email", "E-mail"], ["post", "Post"], ["agenda", "Pauta de reunião"]]],
];
const TOPIC = new Set(["ideas", "outline", "email", "post", "agenda"]);

/// A picture as the worker takes it: a JPEG data URL of at most `max` characters (IMAGE_CHARS in loway/api/ai-config.js).
export async function shrink(file, max = 900000) {
  const pic = await createImageBitmap(file);
  try {
    for (const [side, quality] of [[1600, .85], [1600, .7], [1200, .7], [900, .6], [600, .5]]) {
      const k = Math.min(1, side / Math.max(pic.width, pic.height)), canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(pic.width * k)), height: Math.max(1, Math.round(pic.height * k)) }), g = canvas.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height); g.drawImage(pic, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", quality);
      if (url.length <= max) return url;
    }
  } finally { pic.close(); }
  throw new Error("A imagem é grande demais.");
}

/// The answer as it goes into a note: without a fence around the whole of it, and without pictures, which would
/// make everyone who opens the note fetch an address the model wrote.
export function clean(text) {
  const t = text.trim(), fence = /^```(?:markdown|md)?[ \t]*\n([\s\S]*?)\n```$/.exec(t);
  return (fence && !/^```/m.test(fence[1]) ? fence[1] : t)
    .replace(/!\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, "$1").replace(/<img\b[^>]*>/gi, "").trim();
}

/// Reads the worker's lines, giving each piece to `on`; {cut, model}: whether it was cut at the model's limit, and who answered.
export async function read(stream, on) {
  const reader = stream.getReader(), decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = rest.split("\n"); rest = lines.pop();
    for (const line of lines) {
      if (!line) continue;
      const m = JSON.parse(line);
      if (m.error) throw new Error(m.error);
      if (m.t) on(m.t);
      if (m.done) return { cut: !!m.cut, model: m.model };
    }
    if (done) throw new Error("A resposta foi interrompida. Tente de novo.");
  }
}

const css = `
#lw-ai{position:fixed;top:calc(56px + env(safe-area-inset-top));right:8px;bottom:calc(8px + max(env(safe-area-inset-bottom),var(--lw-kb,0px)));width:min(400px,calc(100vw - 16px));z-index:21;display:none;flex-direction:column;overflow:hidden}
#lw-ai.open{display:flex}
#lw-ai header{flex:none;display:flex;align-items:center;gap:8px;padding:14px 14px 8px}
#lw-ai h1{flex:none;margin:0;font-size:15px;line-height:22px;font-weight:600}
#lw-ai header select{flex:1;width:auto;min-width:0;text-overflow:ellipsis}#lw-ai header .x{flex:none;margin-left:auto}
#lw-ai .quota{padding:0 14px 6px}
#lw-ai main{flex:1;min-height:0;overflow-y:auto;padding:6px 14px 14px;display:flex;flex-direction:column;gap:14px}
#lw-ai main>*{flex-shrink:0}
#lw-ai .acts{display:flex;flex-direction:column;gap:8px}
#lw-ai .row{display:flex;gap:6px;flex-wrap:wrap}
#lw-ai .row select{width:auto;height:28px}
#lw-ai .out{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5;user-select:text;cursor:text}
#lw-ai form{flex:none;display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--q-border);padding:12px 14px}
#lw-ai form textarea{resize:none}
#lw-ai .ctx{display:flex;align-items:center;gap:8px;font-size:12px;line-height:16px;color:var(--q-muted-fg);min-width:0}
#lw-ai .ctx span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#lw-ai .end{display:flex;align-items:center;gap:8px}#lw-ai .end .by{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#lw-ai .pic{display:flex;align-items:center;gap:8px}#lw-ai .pic img{height:44px;max-width:120px;object-fit:cover;border-radius:6px;border:1px solid var(--q-border)}
#lw-ai [hidden]{display:none!important}
@media (max-width:640px){#lw-ai{left:8px;width:auto}}
`;
const PUT_ERRORS = {
  moved: "A seleção mudou. Use “Inserir abaixo” ou copie a resposta.", locked: "Esta nota está bloqueada para edição.", closed: "A nota desta resposta não está mais aberta.",
  cells: "Não dá para substituir células de tabela. Copie a resposta.", empty: "Não há nada para inserir.", unsupported: "Esta página não aceita texto.",
};

export function mount({ token, canWrite, icon, opened, storage = localStorage }) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
  const root = $(`<aside id="lw-ai" class="q-ui q-popover q-raised" role="dialog" aria-label="IA">
    <header><h1>IA</h1><select class="q-field sm" aria-label="Modelo de IA" hidden></select><button class="new q-btn ghost" hidden>Limpar</button><button class="x q-btn ghost xs square" title="Fechar (Esc)" aria-label="Fechar">${icon("x")}</button></header>
    <div class="quota q-caption" hidden></div>
    <main class="q-scroll"><div class="msg" role="status"></div><div class="out" hidden></div><div class="use row" hidden></div>
      <div class="acts">${GROUPS.map(([name, list]) => `<div class="q-label muted">${name}</div><div class="row">${list.map(([id, label, options]) => options
        ? `<select class="q-field sm" data-pick="${id}" aria-label="${label}"><option value="">${label}…</option>${Object.entries(options).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>`
        : `<button type="button" class="q-btn outline tool" data-act="${id}">${label}</button>`).join("")}</div>`).join("")}</div></main>
    <form><label class="ctx"><input class="q-check" type="checkbox" checked><span></span></label>
      <textarea class="q-field" rows="3" maxlength="4000" aria-label="Pedido para a IA"></textarea>
      <div class="pic" hidden><img alt="Imagem anexada"><button type="button" class="unpic q-btn ghost tool">Remover imagem</button></div>
      <div class="end"><button type="button" class="addpic q-btn outline tool" title="Você também pode colar uma imagem no pedido">Anexar imagem</button><input type="file" accept="image/png,image/jpeg,image/webp" hidden><span class="q-caption by"></span><button class="go q-btn primary">Enviar</button></div>
      <div class="q-caption">Modelos gratuitos podem guardar o que você enviar. Não mande dados sigilosos ou de clientes.</div></form></aside>`);
  document.body.append(root);
  const q = (s) => root.querySelector(s), picker = q("header select"), out = q(".out"), use = q(".use"), prompt = q("textarea"), withNote = q(".ctx input"), go = q(".go"), file = q("input[type=file]");
  // the wasm editor listens to the whole page for keys and pointer events: what happens in here stays in here
  for (const t of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste", "copy", "cut", "compositionstart", "compositionupdate", "compositionend", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "wheel", "contextmenu"])
    root.addEventListener(t, (e) => { if (e.type !== "keydown" || e.key !== "Escape") e.stopPropagation(); });

  // `page`: the note as last read; `result`: the answer, with the request it came from and the note it is about
  // `want`: the model the person picked, kept while another stands in for it; `image`: the picture for the next request
  let page = {}, result = null, running = null, providers = [], seq = 0, want = storage.getItem("waydocs.ai"), image = "";
  const say = (text = "", tone = "destructive") => { q(".msg").innerHTML = text ? `<div class="q-notice"><span class="q-dot ${tone}"></span><div>${esc(text)}</div></div>` : ""; };
  /// A question to the editor, answered on its next look (every 160 ms).
  const editor = async (ask, reply, value) => {
    const n = ++seq;
    window[reply] = null; window[ask] = value(n);
    for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 50)); if (window[reply]?.n === n) return window[reply]; }
    window[ask] = null;
    throw new Error("O editor não respondeu. Tente de novo.");
  };
  const look = async () => { page = await editor("LOWAY_AI_ASK", "LOWAY_AI_TEXT", (n) => n); draw(); };

  const chosen = () => { for (const p of providers) for (const m of p.models) if (m.id === picker.value) return { ...m, provider: p, left: left(p, m) }; };
  /// What is left of a model for this person today: of the team's, and of their share where there is one.
  const left = (p, m) => Math.max(0, Math.min(m.limit - m.used, p.person ? p.person.limit - p.person.used : Infinity));
  // an adjustment is about the same picture as the answer
  const picture = () => image || result?.request.image || "";
  const fits = (p, m) => left(p, m) > 0 && (m.image || !picture());
  const back = (p) => `${new Date(p.resets).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", hour: "2-digit", minute: "2-digit" })}, horário de Brasília`;
  function drawModels() {
    picker.innerHTML = providers.map((p) => `<optgroup label="${esc(p.name)}">${p.models.map((m) => `<option value="${esc(m.id)}" ${fits(p, m) ? "" : "disabled"}>${esc(m.name)} · ${m.used.toLocaleString("pt-BR")}/${m.limit.toLocaleString("pt-BR")}${!m.image && picture() ? " · só texto" : p.person && m.used < m.limit && !left(p, m) ? " · seu limite" : ""}</option>`).join("")}</optgroup>`).join("");
    // the model the person picked while it can take the request, else the first that can
    const all = providers.flatMap((p) => p.models), free = providers.flatMap((p) => p.models.filter((m) => fits(p, m)));
    picker.value = (free.find((m) => m.id === want) ?? free[0] ?? all[0])?.id ?? "";
    picker.hidden = !all.length;
  }

  function draw() {
    const busy = !!running, model = chosen(), ready = !!model && fits(model.provider, model);
    q(".quota").hidden = !model;
    if (model) {
      const p = model.provider, n = (x) => x.toLocaleString("pt-BR"), team = `o time usou ${n(model.used)} de ${n(model.limit)}${p.shared ? ` no ${p.name}` : ""}`;
      q(".quota").textContent = `${model.left === 1 ? "Resta 1 pedido" : `Restam ${n(model.left)} pedidos`} hoje: ${p.person ? `você usou ${p.person.used} de ${p.person.limit} e ` : ""}${team}. Renova ${back(p)}.`;
    }
    q(".by").textContent = result?.by && !busy ? `Respondido por ${result.by}` : "";
    q(".pic").hidden = !image; q(".addpic").hidden = !!image; q(".addpic").disabled = busy; q(".unpic").disabled = busy;
    if (image && q(".pic img").src !== image) q(".pic img").src = image;
    const note = page.selection ? `Usar o trecho selecionado em “${page.title || "Sem título"}”` : page.id ? `Usar a nota “${page.title || "Sem título"}”` : "Nenhuma nota aberta";
    q(".ctx span").textContent = note; withNote.disabled = !page.id;
    q(".acts").hidden = busy || !!result;
    q(".new").hidden = busy || !result;
    out.hidden = !(busy || result); use.hidden = busy || !result;
    root.querySelectorAll("[data-act],[data-pick]").forEach((b) => { b.disabled = !ready; });
    picker.disabled = busy;
    go.disabled = !ready && !busy; go.textContent = busy ? "Parar" : "Enviar"; go.className = `go q-btn ${busy ? "outline" : "primary"}`;
    prompt.placeholder = result ? "Peça um ajuste na resposta…" : "Peça algo para a IA…";
    if (result && !busy) {
      const into = canWrite && result.page.id && result.page.editable;
      // the answer comes without pictures: over a selection that has some, it would delete them
      const over = into && result.used === "selection" && !/!\[|<img\b/i.test(result.page.selection);
      use.innerHTML = `${over ? `<button class="q-btn primary tool" data-use="replace">Substituir seleção</button>` : ""}
        ${into ? `<button class="q-btn outline tool" data-use="insert">Inserir abaixo</button>` : ""}
        <button class="q-btn outline tool" data-use="copy">Copiar</button><button class="q-btn ghost tool" data-use="again">Tentar de novo</button>`;
    }
  }

  async function api(init) {
    let r;
    try { r = await fetch("/api/ai", { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` } }); }
    catch (e) { if (e?.name === "AbortError") throw e; throw new Error("Sem conexão com a IA. Verifique a internet e tente de novo."); }
    // a page served without the worker answers with something else
    if (!/json/.test(r.headers.get("Content-Type") || "")) throw new Error("A IA ainda não está disponível neste endereço.");
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || "A IA falhou. Tente de novo.");
    return r;
  }

  /// The models and what is left of each, as they stand for the whole team now.
  async function connect() {
    const first = !providers.length;
    try {
      providers = (await (await api()).json()).providers;
      drawModels();
      if (!providers.length) say("A IA ainda não foi configurada: falta cadastrar a chave de um provedor na Cloudflare.", "warning");
      else if (!chosen().left) say(`Os pedidos de hoje acabaram em todos os modelos. Os primeiros voltam ${back(providers.reduce((a, b) => (b.resets < a.resets ? b : a)))}.`, "warning");
      else if (first) say();
    } catch (e) { say(e.message); }
    draw();
  }

  async function run(request) {
    const model = chosen();
    if (running || !model || !fits(model.provider, model)) return;
    const abort = running = new AbortController();
    const before = result;
    say(); out.textContent = "Pensando…"; draw();
    let text = "";
    try {
      const body = { model: model.id, action: request.action, option: request.option, instruction: request.instruction, previous: request.previous, image: request.image || undefined };
      let used = request.used, about = request.page;
      if (!about) {
        await look();
        about = page; used = !withNote.checked || !page.id ? "" : page.selection ? "selection" : "text";
        if (request.action !== "ask" && !TOPIC.has(request.action) && !used && !request.image) throw new Error("Abra uma nota ou selecione um trecho, e marque a opção de usar o texto.");
      }
      if (used) { body.title = about.title; body.text = about[used]; }
      const r = await api({ method: "POST", body: JSON.stringify(body), signal: abort.signal });
      const now = Number(r.headers.get("X-AI-Used")) || model.used + 1;
      for (const m of model.provider.models) if (model.provider.shared || m.id === model.id) m.used = now;
      if (model.provider.person) model.provider.person.used = Number(r.headers.get("X-AI-Mine")) || model.provider.person.used + 1;
      const { cut, model: who } = await read(r.body, (t) => {
        const end = q("main").scrollHeight - q("main").scrollTop - q("main").clientHeight < 40;
        text += t; out.textContent = text; if (end) q("main").scrollTop = q("main").scrollHeight;
      });
      if (!text.trim()) throw new Error("A IA respondeu sem texto. Tente de novo.");
      result = { text: clean(text), request: { ...request, page: about, used }, page: about, used,
        by: providers.flatMap((p) => p.models).find((m) => m.id === who)?.name ?? (model.provider.shared && who ? who.split("/").pop().replace(":free", "") : model.name) };
      prompt.value = ""; image = "";
      // the last one of the day: the next request goes to a model that still has some
      drawModels();
      if (cut) say("A resposta chegou ao limite de tamanho e pode estar incompleta.", "warning");
    } catch (e) {
      // an answer that didn't come whole is not offered for the note; the one before it stays
      result = before;
      await connect();
      say(abort.signal.aborted ? "Resposta interrompida." : e.message, abort.signal.aborted ? "warning" : "destructive");
    }
    running = null; out.textContent = result?.text ?? ""; draw();
  }

  const submit = () => {
    if (running) return running.abort();
    const instruction = prompt.value.trim();
    if (!instruction) return prompt.focus();
    // an adjustment stays about the same note and text, whatever is open or selected by now
    run(result ? { action: "ask", instruction, previous: result.text, image: picture(), page: result.page, used: result.used } : { action: "ask", instruction, image });
  };
  q("form").onsubmit = (e) => { e.preventDefault(); submit(); };
  prompt.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!running) submit(); } };
  root.querySelectorAll("[data-act]").forEach((b) => b.onclick = () => run({ action: b.dataset.act, instruction: prompt.value.trim(), image }));
  root.querySelectorAll("[data-pick]").forEach((s) => s.onchange = () => { const option = s.value; s.value = ""; if (option) run({ action: s.dataset.pick, option, instruction: prompt.value.trim(), image }); });
  picker.onchange = () => { want = picker.value; storage.setItem("waydocs.ai", want); draw(); };
  const attach = async (f) => {
    if (running || !f) return;
    try { const was = picker.value; image = await shrink(f); say(); drawModels(); if (picker.value !== was) say("O modelo escolhido não lê imagens. Outro vai responder este pedido.", "warning"); }
    catch (e) { say(e.message === "A imagem é grande demais." ? e.message : "Não foi possível abrir essa imagem."); }
    draw();
  };
  q(".addpic").onclick = () => file.click();
  file.onchange = () => { attach(file.files[0]); file.value = ""; };
  q(".unpic").onclick = () => { image = ""; say(); drawModels(); draw(); };
  prompt.onpaste = (e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); attach(f); } };
  q(".new").onclick = () => { result = null; image = ""; say(); drawModels(); draw(); look().catch((e) => say(e.message)); prompt.focus(); };
  use.onclick = async (e) => {
    const how = e.target.closest("[data-use]")?.dataset.use, r = result;
    if (!how || !r) return;
    if (how === "again") return run(r.request);
    try {
      if (how === "copy") { await navigator.clipboard.writeText(r.text); return say("Resposta copiada.", "success"); }
      use.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      const done = await editor("LOWAY_AI_PUT", "LOWAY_AI_DONE", (n) => ({ n, id: r.page.id, text: r.text, ...(how === "replace" ? { was: r.page.selection } : {}) }));
      if (done.error) throw new Error(PUT_ERRORS[done.error] || "Não foi possível inserir a resposta.");
      say(how === "replace" ? "Seleção substituída. Para voltar atrás, desfaça no editor." : "Resposta inserida. Para voltar atrás, desfaça no editor.", "success");
    } catch (err) { say(err.message); }
    draw();
  };

  const toggle = (on) => {
    if (on === root.classList.contains("open")) return;
    root.classList.toggle("open", on);
    if (!on) return;
    opened?.(); draw(); connect(); look().catch((e) => say(e.message)); prompt.focus();
  };
  // the selection can change while the panel is open: what it says it will use follows
  root.addEventListener("pointerenter", () => { if (!running && !result) look().catch(() => {}); });
  q(".x").onclick = () => toggle(false);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });
  window.LOWAY_TOGGLE_AI = () => toggle(!root.classList.contains("open"));
  window.LOWAY_CLOSE_AI = () => toggle(false);
}
