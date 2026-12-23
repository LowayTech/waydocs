// Waydocs: the AI panel. A prompt of one's own or a ready action over the open note (or what is selected in it);
// the answer comes from /api/ai (loway/api/worker.js, which holds the providers' keys) and goes into the note only
// when the person says so. Each note has its conversation, kept in this browser (`chats`), and it goes along with every
// request: the AI knows what was asked and changed before. The note's text comes and goes through src/app/loway.rs (`ai_bridge`):
// LOWAY_AI_ASK -> LOWAY_AI_TEXT, LOWAY_AI_PUT -> LOWAY_AI_DONE.
const $ = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// the ids and options are the worker's (ACTIONS); `topic`: it can go by the prompt alone
export const GROUPS = [
  ["Editar", [["improve", "Melhorar escrita"], ["fix", "Corrigir gramática"], ["shorter", "Encurtar"], ["longer", "Alongar"], ["simplify", "Simplificar"],
    ["tone", "Mudar tom", { profissional: "Profissional", casual: "Casual", direto: "Direto", amigavel: "Amigável", confiante: "Confiante" }]]],
  ["Entender", [["summary", "Resumir"], ["points", "Pontos principais"], ["todos", "Extrair tarefas"], ["explain", "Explicar"], ["table", "Virar tabela"],
    ["translate", "Traduzir", { auto: "Automático (PT ⇄ EN)", pt: "Português", en: "Inglês", es: "Espanhol", fr: "Francês", de: "Alemão", it: "Italiano", ja: "Japonês", zh: "Chinês" }]]],
  ["Escrever", [["continue", "Continuar"], ["ideas", "Ideias"], ["outline", "Esboço"], ["email", "E-mail"], ["post", "Post"], ["agenda", "Pauta de reunião"]]],
];
const TOPIC = new Set(["ideas", "outline", "email", "post", "agenda"]);

const NAMES = Object.fromEntries(GROUPS.flatMap(([, list]) => list.map(([id, label, options]) => [id, [label, options]])));
/// What the person asked in a turn, in words: for the conversation shown and for the AI.
export function asked({ action, option, instruction }) {
  const [label, options] = NAMES[action] ?? [];
  return [label && `${label}${option ? `: ${options?.[option] ?? option}` : ""}`, instruction].filter(Boolean).join(" — ");
}

/// The conversations kept in this browser for one person, by note: {<note>: {at, turns}}, the ones used last when they
/// don't all fit. Neither the note's text nor a picture is kept, only what was asked and answered.
/// `where(note)`: the name a renamed note has now (loway-sync.js); its conversation goes along.
export function chats(storage, who, max = 2e6, where = (note) => note) {
  const name = `waydocs.ai.chats.${who}`;
  const all = () => { try { return JSON.parse(storage.getItem(name)) || {}; } catch { return {}; } };
  const save = (box) => { try { storage.setItem(name, JSON.stringify(box)); } catch (e) { console.warn("waydocs: conversa da IA", e); } };
  const move = (from, to) => { const box = all(); if (from === to || !box[from]) return; box[to] = box[from]; delete box[from]; save(box); };
  return {
    move,
    of(note) {
      const box = all();
      if (note && !box[note]) { const old = Object.keys(box).find((k) => k !== note && where(k) === note); if (old) { move(old, note); return box[old].turns; } }
      return box[note]?.turns ?? [];
    },
    keep(note, turns) {
      const box = all();
      if (turns.length) box[note] = { at: Date.now(), turns: turns.slice(-40).map(({ action, option, instruction, on, pic, text, by, at, applied }) => ({ action, option, instruction, on, pic, text, by, at, applied })) };
      else delete box[note];
      for (const old of Object.keys(box).sort((a, b) => box[a].at - box[b].at)) { if (JSON.stringify(box).length <= max || old === note) break; delete box[old]; }
      save(box);
    },
  };
}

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
/// make everyone who opens the note fetch an address the model wrote. Taking one out can leave another (one inside
/// it), so it goes on until there are none; what the editor would still read as one, brackets and all, becomes a link.
export function clean(text) {
  const t = text.trim(), fence = /^```(?:markdown|md)?[ \t]*\n([\s\S]*?)\n```$/.exec(t);
  let s = fence && !/^```/m.test(fence[1]) ? fence[1] : t;
  for (let was; was !== s;) { was = s; s = s.replace(/!\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, "$1").replace(/<img\b[^>]*>/gi, ""); }
  // a picture ends in its paragraph, at `](address)`, or anywhere when the text defines addresses (`[name]: address`)
  const named = /^[ \t>*+-]*\[[^\n]+\]:/m.test(s);
  return s.split(/(\n[ \t]*\n)/).map((part) => { const end = named ? part.length : part.lastIndexOf("]("); return part.replace(/!(?=\[)/g, (mark, i) => (i < end ? "" : mark)); }).join("").trim();
}

const cellsOf = (line) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => esc(c.trim().replace(/\\\|/g, "|")));
/// The answer as the panel shows it: its Markdown tables drawn, the rest as written. Everything in it is escaped.
export function render(text) {
  const lines = String(text).split("\n"), row = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join("")}</tr>`;
  let html = "", plain = [], fenced = false;
  const flush = () => { html += esc(plain.join("\n")); plain = []; };
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) fenced = !fenced;
    if (!fenced && lines[i].includes("|") && /^\s*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/.test(lines[i + 1] ?? "")) {
      const head = cellsOf(lines[i]), body = [];
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) body.push(cellsOf(lines[i]));
      i--;
      if (plain.length) { flush(); html += "\n"; }
      html += `<div class="tbl"><table><thead>${row(head, "th")}</thead><tbody>${body.map((r) => row(head.map((_, k) => r[k] ?? ""), "td")).join("")}</tbody></table></div>`;
    } else plain.push(lines[i]);
  }
  flush();
  return html;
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
#lw-ai .log{display:flex;flex-direction:column;gap:18px}#lw-ai .log:empty{display:none}#lw-ai .turn{display:flex;flex-direction:column;gap:8px}
#lw-ai .ask{align-self:flex-end;max-width:88%;padding:7px 11px;border-radius:12px;background:var(--q-accent);color:var(--q-accent-fg);white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45;user-select:text;cursor:text}
#lw-ai .on{align-self:flex-end;margin-top:-4px}
#lw-ai .out{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5;user-select:text;cursor:text}
#lw-ai .tbl{overflow-x:auto;white-space:normal;margin:4px 0}#lw-ai table{border-collapse:collapse;font-size:12px}#lw-ai th,#lw-ai td{border:1px solid var(--q-border);padding:4px 8px;text-align:left;vertical-align:top}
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

export function mount({ token, who = "", canWrite, icon, opened, where, storage = localStorage }) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
  const root = $(`<aside id="lw-ai" class="q-ui q-popover q-raised" role="dialog" aria-label="IA">
    <header><h1>IA</h1><select class="q-field sm" aria-label="Modelo de IA" hidden></select><button class="new q-btn ghost" hidden>Limpar</button><button class="x q-btn ghost xs square" title="Fechar (Esc)" aria-label="Fechar">${icon("x")}</button></header>
    <div class="quota q-caption" hidden></div>
    <main class="q-scroll"><div class="msg" role="status"></div><div class="log"></div>
      <div class="acts">${GROUPS.map(([name, list]) => `<div class="q-label muted">${name}</div><div class="row">${list.map(([id, label, options]) => options
        ? `<select class="q-field sm" data-pick="${id}" aria-label="${label}"><option value="">${label}…</option>${Object.entries(options).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>`
        : `<button type="button" class="q-btn outline tool" data-act="${id}">${label}</button>`).join("")}</div>`).join("")}</div></main>
    <form><label class="ctx"><input class="q-check" type="checkbox" checked><span></span></label>
      <textarea class="q-field" rows="3" maxlength="4000" aria-label="Pedido para a IA"></textarea>
      <div class="pic" hidden><img alt="Imagem anexada"><button type="button" class="unpic q-btn ghost tool">Remover imagem</button></div>
      <div class="end"><button type="button" class="addpic q-btn outline tool" title="Você também pode colar uma imagem no pedido">Anexar imagem</button><input type="file" accept="image/png,image/jpeg,image/webp" hidden><button type="button" class="more q-btn outline tool" hidden>Funções</button><span class="by"></span><button class="go q-btn primary">Enviar</button></div>
      <div class="q-caption">Modelos gratuitos podem guardar o que você enviar. Não mande dados sigilosos ou de clientes.</div></form></aside>`);
  document.body.append(root);
  const q = (s) => root.querySelector(s), picker = q("header select"), log = q(".log"), prompt = q("textarea"), withNote = q(".ctx input"), go = q(".go"), file = q("input[type=file]");
  // the wasm editor listens to the whole page for keys and pointer events: what happens in here stays in here
  for (const t of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste", "copy", "cut", "compositionstart", "compositionupdate", "compositionend", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "wheel", "contextmenu"])
    root.addEventListener(t, (e) => { if (e.type !== "keydown" || e.key !== "Escape") e.stopPropagation(); });

  // `page`: the note as last read; `turns`: its conversation ({action, option, instruction, on, pic, text, by, at, applied},
  // and until the page is reloaded `selection` and `image`, what the answer is about); `live`: the turn being answered
  // `want`: the model the person picked, kept while another stands in for it; `image`: the picture for the next request
  const box = chats(storage, who, undefined, where);
  let page = {}, chat = null, turns = [], live = null, running = null, providers = [], seq = 0, want = storage.getItem("waydocs.ai"), image = "", acts = false, connecting = null, looking = Promise.resolve();
  const say = (text = "", tone = "destructive") => { q(".msg").innerHTML = text ? `<div class="q-notice"><span class="q-dot ${tone}"></span><div>${esc(text)}</div></div>` : ""; };
  /// A question to the editor, answered on its next look (every 160 ms).
  const editor = async (ask, reply, value) => {
    const n = ++seq;
    window[reply] = null; window[ask] = value(n);
    for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 50)); if (window[reply]?.n === n) return window[reply]; }
    window[ask] = null;
    throw new Error("O editor não respondeu. Tente de novo.");
  };
  // one question at a time: the editor answers only the last
  const look = () => looking = looking.catch(() => {}).then(async () => {
    const now = await editor("LOWAY_AI_ASK", "LOWAY_AI_TEXT", (n) => n), note = now.path || now.id || "";
    // renamed: the same conversation goes on
    if (now.id && now.id === page.id && chat && note !== chat) { box.move(chat, note); chat = note; }
    // another note opened while an answer is on its way: it stays the first one's, and goes into no other
    if (live && note !== chat) return;
    page = now;
    if (note !== chat) { chat = note; turns = box.of(note); acts = false; drawModels(); drawLog(); }
    draw();
  });

  const chosen = () => { for (const p of providers) for (const m of p.models) if (m.id === picker.value) return { ...m, provider: p, left: left(p, m) }; };
  /// The person's share, where there is one: of all the provider's models, or of this one.
  const mine = (p, m) => p.person ?? m.person;
  /// What is left of a model for this person today: of the team's, and of their share.
  const left = (p, m) => { const own = mine(p, m); return Math.max(0, Math.min(m.limit - m.used, own ? own.limit - own.used : Infinity)); };
  // what is said next is about the same picture as the last answer
  const picture = () => image || turns.at(-1)?.image || "";
  const fits = (p, m) => left(p, m) > 0 && (m.image || !picture());
  const back = (p) => `${new Date(p.resets).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", hour: "2-digit", minute: "2-digit" })}, horário de Brasília`;
  function drawModels() {
    picker.innerHTML = providers.map((p) => `<optgroup label="${esc(p.name)}">${p.models.map((m) => `<option value="${esc(m.id)}" ${fits(p, m) ? "" : "disabled"}>${esc(m.name)} · ${m.used.toLocaleString("pt-BR")}/${m.limit.toLocaleString("pt-BR")}${!m.image && picture() ? " · só texto" : mine(p, m) && m.used < m.limit && !left(p, m) ? " · seu limite" : ""}</option>`).join("")}</optgroup>`).join("");
    // the model the person picked while it can take the request, else the first that can
    const all = providers.flatMap((p) => p.models), free = providers.flatMap((p) => p.models.filter((m) => fits(p, m)));
    picker.value = (free.find((m) => m.id === want) ?? free[0] ?? all[0])?.id ?? "";
    picker.hidden = !all.length;
  }

  function draw() {
    const busy = !!running, model = chosen(), ready = !!model && fits(model.provider, model);
    q(".quota").hidden = !model;
    if (model) {
      const p = model.provider, own = mine(p, model), n = (x) => x.toLocaleString("pt-BR"), team = `o time usou ${n(model.used)} de ${n(model.limit)}${p.shared ? ` no ${p.name}` : ""}`;
      q(".quota").textContent = `${model.left === 1 ? "Resta 1 pedido" : `Restam ${n(model.left)} pedidos`} hoje: ${own ? `você usou ${own.used} de ${own.limit} e ` : ""}${team}. Renova ${back(p)}.`;
    }
    q(".pic").hidden = !image; q(".addpic").hidden = !!image; q(".addpic").disabled = busy; q(".unpic").disabled = busy;
    if (image && q(".pic img").src !== image) q(".pic img").src = image;
    const note = page.selection ? `Usar o trecho selecionado em “${page.title || "Sem título"}”` : page.id ? `Usar a nota “${page.title || "Sem título"}”` : "Nenhuma nota aberta";
    q(".ctx span").textContent = note; withNote.disabled = !page.id;
    q(".acts").hidden = busy || (turns.length > 0 && !acts);
    q(".more").hidden = busy || !turns.length; q(".more").setAttribute("aria-expanded", acts);
    q(".new").hidden = busy || !turns.length;
    log.querySelectorAll("[data-use]").forEach((b) => { b.disabled = busy || (b.dataset.use === "again" && !ready); });
    root.querySelectorAll("[data-act],[data-pick]").forEach((b) => { b.disabled = !ready; });
    picker.disabled = busy;
    go.disabled = !ready && !busy; go.textContent = busy ? "Parar" : "Enviar"; go.className = `go q-btn ${busy ? "outline" : "primary"}`;
    prompt.placeholder = turns.length ? "Continue a conversa…" : "Peça algo para a IA…";
  }

  /// The conversation: what was asked, the answer, and what can be done with it.
  function drawLog() {
    log.innerHTML = [...turns, ...(live ? [live] : [])].map((t, i) => {
      const last = i === turns.length - 1, into = canWrite && page.id && page.editable;
      // the answer comes without pictures: over a selection that has some, it would delete them
      const over = into && t.on === "selection" && t.selection && !/!\[|<img\b/i.test(t.selection);
      const on = [t.on === "selection" ? "sobre o trecho selecionado" : "", t.pic ? "com imagem" : ""].filter(Boolean).join(", ");
      return `<div class="turn"><div class="ask">${esc(asked(t))}</div>${on ? `<div class="on q-caption">${on}</div>` : ""}<div class="out">${t === live ? "Pensando…" : render(t.text)}</div>${t === live ? "" : `<div class="q-caption">Respondido por ${esc(t.by)}${t.applied ? " · colocado na nota" : ""}</div>
        <div class="row">${over ? `<button class="q-btn primary tool" data-i="${i}" data-use="replace">Substituir seleção</button>` : ""}${into ? `<button class="q-btn outline tool" data-i="${i}" data-use="insert">Inserir abaixo</button>` : ""}
        <button class="q-btn outline tool" data-i="${i}" data-use="copy">Copiar</button>${last ? `<button class="q-btn ghost tool" data-i="${i}" data-use="again">Tentar de novo</button>` : ""}</div>`}</div>`;
    }).join("");
  }
  const bottom = () => { q("main").scrollTop = q("main").scrollHeight; };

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

  /// `again`: the last turn asked once more, in its place.
  async function run(request, again) {
    if (running || !chosen()) return;
    const abort = running = new AbortController(), typed = prompt.value;
    say(); draw();
    let text = "";
    try {
      // the note as it is now, not as it was when the conversation began
      await look();
      const model = chosen(), base = again ? turns.slice(0, -1) : turns, on = !withNote.checked || !page.id ? "" : page.selection ? "selection" : "text";
      if (!model || !fits(model.provider, model)) throw new Error("Este modelo não pode responder agora. Escolha outro.");
      if (request.action !== "ask" && !TOPIC.has(request.action) && !on && !request.image) throw new Error("Abra uma nota ou selecione um trecho, e marque a opção de usar o texto.");
      const body = { model: model.id, action: request.action, option: request.option, instruction: request.instruction, image: request.image || undefined };
      if (on) { body.note = on; body.title = page.title; body.text = page[on === "text" ? "text" : "selection"]; }
      body.history = []; let room = 40000;
      for (const t of [...base].reverse()) { const ask = `${asked(t)}${t.pic ? " (com imagem)" : ""}`; room -= ask.length + t.text.length; if (room < 0) break; body.history.unshift({ ask, answer: t.text, applied: !!t.applied }); }
      const was = turns; turns = base;
      live = { ...request, on, pic: !!request.image, selection: page.selection, at: Date.now() };
      acts = false; prompt.value = ""; drawLog(); draw(); bottom();
      try {
        const r = await api({ method: "POST", body: JSON.stringify(body), signal: abort.signal });
        const now = Number(r.headers.get("X-AI-Used")) || model.used + 1, out = log.querySelector(".turn:last-child .out");
        for (const m of model.provider.models) if (model.provider.shared || m.id === model.id) m.used = now;
        const own = mine(model.provider, model); if (own) own.used = Number(r.headers.get("X-AI-Mine")) || own.used + 1;
        const { cut, model: by } = await read(r.body, (t) => {
          const end = q("main").scrollHeight - q("main").scrollTop - q("main").clientHeight < 40;
          text += t; out.textContent = text; if (end) bottom();
        });
        if (!text.trim()) throw new Error("A IA respondeu sem texto. Tente de novo.");
        turns = [...base, { ...live, text: clean(text), by: providers.flatMap((p) => p.models).find((m) => m.id === by)?.name ?? (model.provider.shared && by ? by.split("/").pop().replace(":free", "") : model.name) }];
        box.keep(chat, turns);
        image = "";
        if (cut) say("A resposta chegou ao limite de tamanho e pode estar incompleta.", "warning");
      } catch (e) { turns = was; throw e; }
      // the last one of the day: the next request goes to a model that still has some
      drawModels();
    } catch (e) {
      // an answer that didn't come whole is not kept; what was typed comes back
      if (!prompt.value) prompt.value = typed;
      await connect();
      say(abort.signal.aborted ? "Resposta interrompida." : e.message, abort.signal.aborted ? "warning" : "destructive");
    }
    running = null; live = null; drawLog(); draw(); if (text) bottom();
    look().catch(() => {});
  }

  const submit = () => {
    if (running) return running.abort();
    const instruction = prompt.value.trim();
    if (!instruction) return prompt.focus();
    run({ action: "ask", instruction, image: picture() });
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
  q(".more").onclick = () => { acts = !acts; draw(); if (acts) q(".acts").scrollIntoView({ block: "end" }); };
  q(".new").onclick = () => {
    if (!confirm("Apagar a conversa desta nota?")) return;
    turns = []; image = ""; box.keep(chat, turns); say(); drawModels(); drawLog(); draw(); prompt.focus();
  };
  log.onclick = async (e) => {
    const b = e.target.closest("[data-use]"), how = b?.dataset.use, t = turns[b?.dataset.i];
    if (!how || !t || running) return;
    if (how === "again") return run({ action: t.action, option: t.option, instruction: t.instruction, image: t.image }, true);
    try {
      if (how === "copy") { await navigator.clipboard.writeText(t.text); return say("Resposta copiada.", "success"); }
      log.querySelectorAll("button").forEach((x) => { x.disabled = true; });
      const done = await editor("LOWAY_AI_PUT", "LOWAY_AI_DONE", (n) => ({ n, id: page.id, text: t.text, ...(how === "replace" ? { was: t.selection } : {}) }));
      if (done.error) throw new Error(PUT_ERRORS[done.error] || "Não foi possível inserir a resposta.");
      t.applied = true; box.keep(chat, turns); drawLog();
      say(how === "replace" ? "Seleção substituída. Para voltar atrás, desfaça no editor." : "Resposta inserida. Para voltar atrás, desfaça no editor.", "success");
    } catch (err) { say(err.message); }
    draw();
  };

  const toggle = (on) => {
    if (on === root.classList.contains("open")) return;
    root.classList.toggle("open", on);
    if (!on) return;
    opened?.(); drawLog(); draw(); connecting = connect(); look().catch((e) => say(e.message)); prompt.focus();
  };
  // the selection can change while the panel is open: what it says it will use follows
  root.addEventListener("pointerenter", () => { if (!running) look().catch(() => {}); });
  q(".x").onclick = () => toggle(false);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });
  window.LOWAY_TOGGLE_AI = () => toggle(!root.classList.contains("open"));
  window.LOWAY_CLOSE_AI = () => toggle(false);
  // the page's right-click menu (src/editor/loway.rs): the panel, and an action on what is selected
  window.LOWAY_AI_QUICK = async (action, option) => {
    toggle(true);
    if (!action) return;
    withNote.checked = true;
    await connecting;
    run({ action, option: option || undefined, instruction: "", image: "" });
  };
}
