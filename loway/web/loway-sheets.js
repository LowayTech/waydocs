// Waydocs spreadsheets: a full spreadsheet editor (Univer, Apache-2.0: formulas, formatting, filters, sorting,
// conditional formatting, data validation, find & replace, links) kept in Firestore (collection "sheets").
// Loaded only when someone opens "Planilhas" (loway.js), so the notes app starts as fast as before.
// A sheet is one document: its snapshot, gzipped and base64'd. Saves are debounced; someone else's save shows up
// here as it arrives. Two people at one sheet: a save reads what is on the server and joins the two, cell by cell
// (`joinSheets`, from the version both started at; of one cell both changed, the last save's stays).

const V = "1.6.3", ESM = "https://esm.sh/@univerjs", CSS = "https://cdn.jsdelivr.net/npm/@univerjs";
const EXTRA = [ // [package, preset export]: each one is optional; if it does not load the editor still works
  ["sheets-conditional-formatting", "UniverSheetsConditionalFormattingPreset"],
  ["sheets-data-validation", "UniverSheetsDataValidationPreset"],
  ["sheets-filter", "UniverSheetsFilterPreset"],
  ["sheets-sort", "UniverSheetsSortPreset"],
  ["sheets-find-replace", "UniverSheetsFindReplacePreset"],
  ["sheets-hyper-link", "UniverSheetsHyperLinkPreset"],
];
const $ = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const pack = async (obj) => b64(new Uint8Array(await new Response(new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()));
const unpack = async (s) => JSON.parse(await new Response(new Blob([unb64(s)]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
const MAX = 900_000; // Firestore: 1 MiB per document

// Quiet's components and tokens come from quiet-ui.css (app.html); here only the page's layout: a Quiet page
// (`background`) under a 48pt header (design::HEADER_H) of ghost buttons, the sheets as cards.
const css = `
#lw-sh{position:fixed;inset:0 0 var(--lw-kb,0px);z-index:25;background:var(--q-bg);display:none;flex-direction:column}
#lw-sh.open{display:flex}
#lw-sh>header{flex:none;display:flex;align-items:center;gap:8px;height:48px;padding:0 10px;padding-top:env(safe-area-inset-top);box-sizing:content-box;border-bottom:1px solid var(--q-border)}
#lw-sh>header h1{margin:0 0 0 4px;font-size:15px;line-height:22px;font-weight:600}#lw-sh>header .sp{flex:1}
#lw-sh .title{flex:1;min-width:0;max-width:420px;font-weight:500}
#lw-sh .list{flex:1;padding:24px;max-width:980px;width:100%;margin:0 auto;display:flex;flex-direction:column;gap:16px}
#lw-sh .new{display:flex;gap:8px}#lw-sh .new input{flex:1}
#lw-sh .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
#lw-sh .q-card{cursor:pointer}#lw-sh .q-card:hover{box-shadow:0 0 0 .5px var(--q-ring),var(--q-shadow-frame)}
#lw-sh .q-card b{font-weight:500;line-height:20px}#lw-sh .card-row{display:flex;gap:6px;margin-top:4px}
#lw-sh .ico{width:32px;height:32px;border-radius:calc(var(--q-r) - 4px);display:grid;place-items:center}
#lw-sh .ed{flex:1;display:none;flex-direction:column;min-height:0;position:relative}#lw-sh.editing .ed{display:flex}#lw-sh.editing .list{display:none}
#lw-sh .ed .host{flex:1;min-height:0;position:relative}
#lw-sh .st{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}#lw-sh .st.bad{color:var(--q-destructive)}
@media(max-width:640px){#lw-sh>header{padding-left:6px;padding-right:6px;gap:4px}#lw-sh .list{padding:16px}#lw-sh .grid{grid-template-columns:1fr 1fr;gap:8px}#lw-sh .st{max-width:28vw}}
@media(max-width:380px){#lw-sh .grid{grid-template-columns:1fr}}
#lw-sh .load{position:absolute;inset:0;display:grid;place-items:center;color:var(--q-muted-fg);background:var(--q-bg);z-index:2}
`;

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b), isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
export function joinSheets(base, mine, theirs) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs) || !isObj(mine) || !isObj(theirs)) return mine;
  const b = isObj(base) ? base : {}, out = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const v = joinSheets(b[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v; }
  return out;
}

// a new spreadsheet two people open at once gets a first tab from each: mine is taken for theirs
export function oneTab(book, theirs) {
  const m = Object.keys(book?.sheets || {}), t = Object.keys(theirs?.sheets || {});
  return m.length !== 1 || t.length !== 1 || m[0] === t[0] ? book : { ...book, id: theirs.id, sheetOrder: theirs.sheetOrder, sheets: { [t[0]]: { ...book.sheets[m[0]], id: t[0] } } };
}

// Univer reads numbers the English way, so "1,5" would stay text. Only what has a decimal comma is converted here:
// "1.5" and "1.500" are left to Univer. (Marking the workbook pt-BR instead makes it read "1.5" as 15.)
const COMMA = /^-?(\d+|\d{1,3}(\.\d{3})+),\d+$/;
export function brNumber(text) {
  const t = typeof text === "string" ? text.trim() : "";
  return COMMA.test(t) && t.replace(/\D/g, "").length <= 15 ? Number(t.replace(/\./g, "").replace(",", ".")) : null;
}
// The functions people write in Portuguese, by the name Univer knows them.
const PT = Object.fromEntries(("SOMA:SUM MÉDIA:AVERAGE MÁXIMO:MAX MÍNIMO:MIN SE:IF SEERRO:IFERROR E:AND OU:OR NÃO:NOT " +
  "CONT.NÚM:COUNT CONT.VALORES:COUNTA CONTAR.VAZIO:COUNTBLANK CONT.SE:COUNTIF CONT.SES:COUNTIFS SOMASE:SUMIF SOMASES:SUMIFS MÉDIASE:AVERAGEIF MÉDIASES:AVERAGEIFS SOMARPRODUTO:SUMPRODUCT " +
  "ARRED:ROUND ARREDONDAR.PARA.CIMA:ROUNDUP ARREDONDAR.PARA.BAIXO:ROUNDDOWN MED:MEDIAN MAIOR:LARGE MENOR:SMALL " +
  "PROCV:VLOOKUP PROCH:HLOOKUP PROCX:XLOOKUP ÍNDICE:INDEX CORRESP:MATCH CONCATENAR:CONCATENATE ESQUERDA:LEFT DIREITA:RIGHT EXT.TEXTO:MID NÚM.CARACT:LEN MAIÚSCULA:UPPER MINÚSCULA:LOWER ARRUMAR:TRIM " +
  "HOJE:TODAY AGORA:NOW DIA:DAY MÊS:MONTH ANO:YEAR").split(" ").map((x) => x.split(":")));
/// A formula as typed here, as Univer reads it: "=SOMA(1,5;2)" is "=SUM(1.5,2)". Text in quotes and sheet names are
/// left alone. A decimal comma is only read where ";" separates the arguments: in "=SOMA(1,5)" it stays two numbers.
export function english(formula) {
  const parts = formula.split(/("(?:[^"]|"")*"|'(?:[^']|'')*'|\{[^{}]*\})/);
  const local = parts.some((p, i) => !(i % 2) && p.includes(";"));
  return parts.map((p, i) => {
    if (i % 2) return p;
    if (local) p = p.replace(/(\d),(?=\d)/g, "$1.").replace(/;/g, ",");
    return p.replace(/(?<![\p{L}\p{N}_.])[\p{L}][\p{L}.]*(?=\()/gu, (name) => PT[name.toUpperCase()] ?? name);
  }).join("");
}
// `cells` is what a set-values mutation is about to write ({row: {column: cell}}), changed in place
export function commaNumbers(cells, isText) {
  for (const [r, row] of Object.entries(cells || {})) for (const [c, cell] of Object.entries(row || {})) {
    if (cell?.f) { if (typeof cell.f === "string") cell.f = english(cell.f); continue; }
    if (!cell || cell.t > 1) continue; // text forced with a leading apostrophe
    const n = brNumber(cell.v);
    if (n !== null && !isText(+r, +c)) { cell.v = n; cell.t = 2; }
  }
}

let libs = null;
function loadLibs() {
  libs ??= (async () => {
    const link = (href) => document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
    const core = await Promise.all([import(`${ESM}/presets@${V}`), import(`${ESM}/preset-sheets-core@${V}`), import(`${ESM}/preset-sheets-core@${V}/locales/pt-BR`)]);
    link(`${CSS}/preset-sheets-core@${V}/lib/index.css`);
    const extras = (await Promise.allSettled(EXTRA.map(async ([pkg, name]) => {
      const [m, loc] = await Promise.all([import(`${ESM}/preset-${pkg}@${V}`), import(`${ESM}/preset-${pkg}@${V}/locales/pt-BR`)]);
      if (typeof m[name] !== "function") throw new Error("sem " + name);
      link(`${CSS}/preset-${pkg}@${V}/lib/index.css`);
      return { preset: m[name], locale: loc.default };
    }))).flatMap((r) => (r.status === "fulfilled" ? [r.value] : (console.warn("waydocs: recurso de planilha indisponível", r.reason), [])));
    return { P: core[0], core: core[1], coreLocale: core[2].default, extras };
  })();
  return libs;
}

export function init(ctx) {
  const { db, fs, me, nick, icon } = ctx;
  const SHEET = '<rect x="2.75" y="1.75" width="12.5" height="14.5" rx="2"/><path d="M2.75 6.25h12.5M2.75 11.25h12.5M7.75 6.25v10"/>'; // assets/icons/doc-table.svg
  const BACK = '<line x1="2.75" y1="9" x2="15.25" y2="9"/><polyline points="7 13.25 2.75 9 7 4.75"/>'; // assets/icons/arrow-left.svg
  const { collection, doc, addDoc, updateDoc, deleteDoc, runTransaction, onSnapshot, query, orderBy, serverTimestamp } = fs;
  document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
  const root = $(`<div id="lw-sh" class="q-ui"><header><button class="q-btn ghost back" hidden>${icon("", BACK)}Planilhas</button><h1 class="h">Planilhas</h1><input class="title q-field sm" type="text" maxlength="80" hidden><span class="sp"></span><span class="st q-caption"></span><button class="q-btn ghost close">Fechar</button></header>
    <div class="list q-scroll"></div><div class="ed"><div class="host"></div><div class="load">Carregando a planilha…</div></div></div>`);
  document.body.append(root);
  // the wasm editor listens to the whole page for keys and pointer events: what happens in here stays in here
  for (const t of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste", "copy", "cut", "compositionstart", "compositionupdate", "compositionend", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "wheel", "contextmenu"]) root.addEventListener(t, (e) => { if (!(e.type === "keydown" && e.key === "Escape")) e.stopPropagation(); });
  const q = (s) => root.querySelector(s), list = q(".list"), host = q(".host"), title = q(".title"), st = q(".st"), back = q(".back"), h1 = q(".h");

  let docs = [], err = "", cur = null, uni = null, wb = null, loading = 0, timer = 0, saved = "", base = null, opening = 0;
  // edits made, and those the server has: a sheet is saved only when the two are one
  let edits = 0, kept = 0, since = 0, saving = null, tries = 0;
  let ready = false, showing = false, look = 0; // the sheet is open; a version of someone else's is being put in
  let awaiting = null; // { data, until }: what this page wrote last, until it comes back (what comes before it is older)
  const dirty = () => edits !== kept;
  const status = (t, bad) => { st.textContent = t; st.classList.toggle("bad", !!bad); };
  const fail = (e) => { console.warn("waydocs sheets:", e); err = e?.code === "permission-denied" ? "Sem permissão: publique a versão mais recente de loway/firebase/firestore.rules." : e?.message || String(e); if (cur) status(err, true); drawList(); };

  function drawList() {
    const previous = list.querySelector(".new input");
    const focused = previous && previous === document.activeElement;
    const when = (ts) => ts?.toDate ? ts.toDate().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "agora";
    list.innerHTML = `${err ? `<div class="q-notice"><span class="q-dot destructive"></span><div>${esc(err)}</div></div>` : ""}
      <form class="new"><input class="q-field" type="text" placeholder="Nome da nova planilha" maxlength="80" ${me.canWrite ? "" : "disabled"} required><button class="q-btn primary" ${me.canWrite ? "" : "disabled"}>Nova planilha</button></form>
      ${docs.length ? `<div class="grid">${docs.map((d) => `<div class="q-card small" data-open="${esc(d.id)}"><div class="ico t1" style="background:var(--q-tint);color:var(--q-tint-fg)">${icon("", SHEET)}</div><b>${esc(d.name || "Sem título")}</b><span class="q-caption">por @${esc(d.by || "?")} · ${when(d.ts)}</span>
        <div class="card-row"><button class="q-btn outline tool" data-open="${esc(d.id)}">Abrir</button>${me.canWrite && (d.createdBy === me.uid || me.admin) ? `<button class="q-btn destructive tool" data-del="${esc(d.id)}">Excluir</button>` : ""}</div></div>`).join("")}</div>` : `<div class="q-empty"><b>Nenhuma planilha ainda.</b><span>Crie a primeira acima.</span></div>`}`;
    const input = list.querySelector(".new input");
    if (previous) input.value = previous.value;
    if (focused) input.focus();
    list.querySelector(".new").onsubmit = async (ev) => {
      ev.preventDefault(); if (!me.canWrite) return; const i = ev.target.querySelector("input"), name = i.value.trim(); if (!name) return; i.value = ""; err = "";
      try { const r = await addDoc(collection(db, "sheets"), { name, data: "", createdBy: me.uid, by: nick, byUid: me.uid, ts: serverTimestamp() }); openSheet(r.id); } catch (e) { fail(e); }
    };
    list.querySelectorAll("[data-open]").forEach((x) => x.onclick = (ev) => { ev.stopPropagation(); openSheet(x.dataset.open); });
    list.querySelectorAll("[data-del]").forEach((x) => x.onclick = async (ev) => { ev.stopPropagation(); const d = docs.find((z) => z.id === x.dataset.del); if (confirm(`Excluir a planilha “${d?.name || ""}”? Isso vale para todo o time.`)) { try { await deleteDoc(doc(db, "sheets", x.dataset.del)); } catch (e) { fail(e); } } });
  }

  async function engine() {
    if (uni) return uni;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // the editor is measured once it is on screen
    const L = await loadLibs(), { createUniver, LocaleType, mergeLocales } = L.P, loc = LocaleType.PT_BR;
    const { univerAPI } = createUniver({
      locale: loc, locales: { [loc]: mergeLocales(L.coreLocale, ...L.extras.map((x) => x.locale)) },
      presets: [L.core.UniverSheetsCorePreset({ container: host }), ...L.extras.map((x) => x.preset())],
    });
    const look = () => { try { univerAPI.toggleDarkMode(document.documentElement.dataset.quiet === "dark"); } catch {} };
    look(); addEventListener("quiet-look", look);
    const onCmd = (p) => { if (loading || !me.canWrite || !cur) return; if (/mutation/.test(p?.id || "") && !/selection/.test(p.id)) { if (!dirty()) since = Date.now(); edits++; status("Editando…"); clearTimeout(timer); timer = setTimeout(save, Math.max(0, Math.min(1400, 6000 - (Date.now() - since)))); } };
    try { univerAPI.addEvent(univerAPI.Event.CommandExecuted, onCmd); } catch { univerAPI.onCommandExecuted?.(onCmd); }
    // typing and pasting both end in this mutation: the one place to read "1,5" as a number
    univerAPI.addEvent(univerAPI.Event.BeforeCommandExecute, (p) => {
      if (loading || p?.id !== "sheet.mutation.set-range-values") return;
      const sheet = univerAPI.getActiveWorkbook()?.getSheetBySheetId(p.params.subUnitId);
      commaNumbers(p.params.cellValue, (r, c) => sheet?.getRange(r, c).getNumberFormat?.() === "@");
    });
    return (uni = univerAPI);
  }

  // false when `still` says the sheet is no longer the one to show (another opened, or typed in meanwhile)
  async function show(snapshot, still) {
    const api = await engine();
    if (!still()) return false;
    loading++; host.inert = true;
    try {
      if (wb) { try { api.disposeUnit(wb.getId()); } catch {} }
      wb = api.createWorkbook(snapshot && snapshot.sheets ? snapshot : {});
      if (!me.canWrite) { try { wb.setEditable(false); } catch {} }
      await new Promise((r) => setTimeout(r, 400)); // the mutations of loading must not count as edits
      dispatchEvent(new Event("resize")); setTimeout(() => dispatchEvent(new Event("resize")), 300);
    } finally { loading--; host.inert = !!loading; }
    return true;
  }

  // one at a time: a save asked for while one is on its way comes after it
  async function save() {
    clearTimeout(timer);
    while (saving) await saving;
    if (!cur || !wb || !dirty() || !me.canWrite) return;
    saving = write(); try { await saving; } finally { saving = null; }
    catchUp();
  }
  async function write() {
    const id = cur.id, at = edits, from = base, had = saved; status("Salvando…");
    const here = () => cur?.id === id;
    try {
      const mine = wb.save(), data = await pack(mine);
      if (data.length > MAX) { status("Planilha grande demais para salvar (limite ≈ 1 MB compactada).", true); return; }
      let whole = mine, out = data;
      await runTransaction(db, async (tx) => {
        const s = await tx.get(doc(db, "sheets", id)); if (!s.exists()) throw new Error("Essa planilha foi excluída.");
        const now = s.data().data || ""; whole = mine; out = data;
        if (now && now !== had && now !== data) { const theirs = await unpack(now); whole = joinSheets(oneTab(from, theirs), oneTab(mine, theirs), theirs); out = await pack(whole); if (out.length > MAX) throw new Error("Planilha grande demais para salvar (limite ≈ 1 MB compactada)."); }
        tx.update(doc(db, "sheets", id), { data: out, by: nick, byUid: me.uid, ts: serverTimestamp() });
      });
      tries = 0; err = "";
      if (!here()) return;
      kept = at; awaiting = { data: out, until: Date.now() + 10_000 };
      if (out === data) { saved = out; base = mine; }
      // someone else's cells came along: shown now, or with the next save when more was typed
      else if (!dirty() && !wb.isCellEditing?.() && await show(whole, () => here() && !dirty())) { saved = out; base = whole; }
      else { saved = data; base = mine; }
      if (here()) status(dirty() ? "Editando…" : "Salvo");
    } catch (e) { fail(e); if (here()) timer = setTimeout(save, Math.min(4000 * 2 ** tries++, 60_000)); }
  }
  // a version of someone else's, shown as soon as nothing is being typed here
  async function catchUp() {
    clearTimeout(look);
    const id = cur?.id, d = id && docs.find((x) => x.id === id);
    if (!d?.data || !ready || showing) return;
    if (awaiting && (d.data === awaiting.data || Date.now() > awaiting.until)) awaiting = null;
    if (dirty() || saving || d.data === saved) return; // the save on its way joins it, and looks again
    if (awaiting || wb?.isCellEditing?.()) { look = setTimeout(catchUp, 800); return; }
    showing = true;
    try {
      const snap = await unpack(d.data), at = edits;
      if (await show(snap, () => cur?.id === id && ready && edits === at && !dirty() && !saving) && cur?.id === id) { saved = d.data; base = snap; status(d.byUid === me.uid ? "Salvo" : `Atualizado por @${d.by}`); }
    } catch (e) { fail(e); return; } finally { showing = false; }
    if (cur?.id === id) look = setTimeout(catchUp, 100); // one more may have come meanwhile
  }
  // leaving with something the server does not have is asked, never silent
  const mayLeave = async () => { try { await wb?.endEditingAsync?.(true); } catch { /* no cell open */ } await save(); return !dirty() || confirm("As últimas mudanças desta planilha não foram salvas. Sair e perder essas mudanças?"); };

  async function openSheet(id) {
    const d = docs.find((x) => x.id === id); if (!d) return;
    const mine = ++opening; clearTimeout(timer); cur = { id, name: d.name }; err = ""; kept = edits; ready = false; awaiting = null;
    root.classList.add("editing"); back.hidden = false; h1.hidden = true; title.hidden = false; title.value = d.name || ""; title.disabled = !me.canWrite; status("Carregando…");
    q(".load").style.display = "grid";
    try {
      const snap = d.data ? await unpack(d.data) : null; if (mine !== opening) return;
      saved = d.data || ""; base = snap;
      if (!await show(snap, () => mine === opening) || mine !== opening) return;
      q(".load").style.display = "none"; status(me.canWrite ? "Salvo" : "Somente leitura");
      ready = true; catchUp(); // saved by someone while it opened
    } catch (e) { fail(e); }
  }
  async function closeSheet(gone) { if (gone !== true && !await mayLeave()) return; opening++; clearTimeout(timer); kept = edits; cur = null; ready = false; root.classList.remove("editing"); back.hidden = true; h1.hidden = false; title.hidden = true; status(""); drawList(); }

  back.onclick = () => closeSheet();
  title.onchange = async () => { const n = title.value.trim(); if (cur && n && n !== cur.name) { cur.name = n; try { await updateDoc(doc(db, "sheets", cur.id), { name: n, by: nick, byUid: me.uid, ts: serverTimestamp() }); } catch (e) { fail(e); } } };
  q(".close").onclick = async () => { if (cur && !await mayLeave()) return; root.classList.remove("open"); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root.classList.contains("open") && !cur) root.classList.remove("open"); });
  addEventListener("beforeunload", (e) => { if (cur && dirty()) { save(); e.preventDefault(); } });

  onSnapshot(query(collection(db, "sheets"), orderBy("ts", "desc")), async (s) => {
    docs = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    for (const c of s.docChanges()) {
      if (!cur || c.doc.id !== cur.id) continue;
      if (c.type === "removed") { await closeSheet(true); err = "Essa planilha foi excluída."; drawList(); continue; }
      const d = c.doc.data({ serverTimestamps: "estimate" });
      if (d.name && d.name !== cur.name) { cur.name = d.name; if (document.activeElement !== title) title.value = d.name; }
      if (dirty() && d.byUid !== me.uid && d.data !== saved) status(`@${d.by} também está editando; as duas versões serão juntadas.`);
      catchUp();
    }
    if (!cur) drawList();
  }, fail);

  drawList();
  return {
    async open(create = false) {
      root.classList.add("open");
      if (create && me.canWrite && cur) await closeSheet();
      if (!cur) drawList();
      if (create && me.canWrite && !cur) list.querySelector(".new input").focus();
    }
  };
}
