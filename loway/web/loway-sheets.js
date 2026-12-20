// Waydocs spreadsheets: a full spreadsheet editor (Univer, Apache-2.0: formulas, formatting, filters, sorting,
// conditional formatting, data validation, find & replace, links) kept in Firestore (collection "sheets").
// Loaded only when someone opens "Planilhas" (loway.js), so the notes app starts as fast as before.
// A sheet is one document: its snapshot, gzipped and base64'd. Saves are debounced; someone else's save shows up
// here as it arrives (the last save wins: this is not a cell-by-cell merge).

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

const css = `
#lw-sh{--bg:#0b0b0c;--bg2:#151517;--fg:#f5f5f6;--mut:#8b8b92;--line:#26262a;--acc:#ececef;--accfg:#0b0b0c;--ok:#4ade80;--bad:#f87171;--badbg:#3a1616;position:fixed;inset:0;z-index:25;background:var(--bg);color:var(--fg);display:none;flex-direction:column;font:14px/1.4 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
#lw-sh.open{display:flex}#lw-sh>header,#lw-sh>header *,#lw-sh .list,#lw-sh .list *{box-sizing:border-box}
#lw-sh>header{display:flex;align-items:center;gap:12px;padding:10px 16px;border-bottom:1px solid var(--line);flex:none}
#lw-sh>header h1{font-size:16px;margin:0;font-weight:700;letter-spacing:-.02em}#lw-sh>header .sp{flex:1}
#lw-sh .btn{border:0;border-radius:999px;padding:8px 16px;background:linear-gradient(180deg,#fff,#c9c9ce);color:#0b0b0c;font-weight:600;font-size:13px;font-family:inherit;cursor:pointer}
#lw-sh .btn.ghost{background:var(--bg2);color:var(--fg);border:1px solid var(--line)}#lw-sh .btn.sm{padding:5px 12px;font-size:12px}#lw-sh .btn:disabled{opacity:.5;cursor:default}
#lw-sh>header input[type=text],#lw-sh .list input[type=text]{height:38px;padding:0 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg2);color:var(--fg);font:inherit}#lw-sh>header input:focus,#lw-sh .list input:focus{outline:2px solid #ffffff55;outline-offset:-1px}
#lw-sh .list{flex:1;overflow:auto;padding:22px;max-width:980px;width:100%;margin:0 auto}
#lw-sh .new{display:flex;gap:8px;margin-bottom:20px}#lw-sh .new input{flex:1}
#lw-sh .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
#lw-sh .card{border:1px solid var(--line);border-radius:14px;padding:14px;background:var(--bg2);display:flex;flex-direction:column;gap:6px;cursor:pointer}#lw-sh .card:hover{border-color:#ffffff40}
#lw-sh .card b{font-size:15px;word-break:break-word}#lw-sh .card small{color:var(--mut)}#lw-sh .card .row{display:flex;gap:6px;margin-top:8px}
#lw-sh .ico{width:34px;height:34px;border-radius:9px;background:#16a34a22;color:#4ade80;display:grid;place-items:center;font-size:18px}
#lw-sh .empty{text-align:center;color:var(--mut);padding:50px 8px}
#lw-sh .err{background:var(--badbg);color:var(--bad);border-radius:10px;padding:9px 12px;margin-bottom:14px;font-size:13px}
#lw-sh .ed{flex:1;display:none;flex-direction:column;min-height:0;position:relative}#lw-sh.editing .ed{display:flex}#lw-sh.editing .list{display:none}
#lw-sh .ed .host{flex:1;min-height:0;position:relative}
#lw-sh .st{font-size:12px;color:var(--mut);white-space:nowrap}#lw-sh .st.bad{color:var(--bad)}
#lw-sh .title{flex:1;max-width:420px;font-weight:600}
#lw-sh .load{position:absolute;inset:0;display:grid;place-items:center;color:var(--mut);background:var(--bg);z-index:2}
`;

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
  const { db, fs, me, nick } = ctx;
  const { collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, serverTimestamp } = fs;
  document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
  const root = $(`<div id="lw-sh"><header><button class="btn ghost sm back" hidden>← Planilhas</button><h1 class="h">Planilhas</h1><input class="title" type="text" maxlength="80" hidden><span class="sp"></span><span class="st"></span><button class="btn ghost sm close">Fechar</button></header>
    <div class="list"></div><div class="ed"><div class="host"></div><div class="load">Carregando a planilha…</div></div></div>`);
  document.body.append(root);
  // the wasm editor listens to the whole page for keys and pointer events: what happens in here stays in here
  for (const t of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste", "copy", "cut", "compositionstart", "compositionupdate", "compositionend", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "wheel", "contextmenu"]) root.addEventListener(t, (e) => { if (!(e.type === "keydown" && e.key === "Escape")) e.stopPropagation(); });
  const q = (s) => root.querySelector(s), list = q(".list"), host = q(".host"), title = q(".title"), st = q(".st"), back = q(".back"), h1 = q(".h");

  let docs = [], err = "", cur = null, uni = null, wb = null, loading = false, dirty = false, timer = 0, saved = "", opening = 0;
  const status = (t, bad) => { st.textContent = t; st.classList.toggle("bad", !!bad); };
  const fail = (e) => { console.warn("waydocs sheets:", e); err = e?.code === "permission-denied" ? "Sem permissão: publique a versão mais recente de loway/firebase/firestore.rules." : e?.message || String(e); if (cur) status(err, true); drawList(); };

  function drawList() {
    const previous = list.querySelector(".new input");
    const focused = previous && previous === document.activeElement;
    const when = (ts) => ts?.toDate ? ts.toDate().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "agora";
    list.innerHTML = `${err ? `<div class="err">${esc(err)}</div>` : ""}
      <form class="new"><input type="text" placeholder="Nome da nova planilha" maxlength="80" ${me.canWrite ? "" : "disabled"} required><button class="btn" ${me.canWrite ? "" : "disabled"}>Nova planilha</button></form>
      ${docs.length ? `<div class="grid">${docs.map((d) => `<div class="card" data-open="${d.id}"><div class="ico">▦</div><b>${esc(d.name || "Sem título")}</b><small>por @${esc(d.by || "?")} · ${when(d.ts)}</small>
        <div class="row"><button class="btn ghost sm" data-open="${d.id}">Abrir</button>${me.canWrite && (d.createdBy === me.uid || me.admin) ? `<button class="btn ghost sm" data-del="${d.id}">Excluir</button>` : ""}</div></div>`).join("")}</div>` : `<div class="empty">Nenhuma planilha ainda.<br>Crie a primeira acima.</div>`}`;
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
    try { univerAPI.toggleDarkMode(true); } catch {}
    const onCmd = (p) => { if (loading || !me.canWrite || !cur) return; if (/mutation/.test(p?.id || "") && !/selection/.test(p.id)) { dirty = true; status("Editando…"); clearTimeout(timer); timer = setTimeout(save, 1400); } };
    try { univerAPI.addEvent(univerAPI.Event.CommandExecuted, onCmd); } catch { univerAPI.onCommandExecuted?.(onCmd); }
    return (uni = univerAPI);
  }

  async function show(snapshot) {
    const api = await engine();
    loading = true;
    try {
      if (wb) { try { api.disposeUnit(wb.getId()); } catch {} }
      wb = api.createWorkbook(snapshot && snapshot.sheets ? snapshot : {});
      if (!me.canWrite) { try { wb.setEditable(false); } catch {} }
      await new Promise((r) => setTimeout(r, 400)); // the mutations of loading must not count as edits
      dispatchEvent(new Event("resize")); setTimeout(() => dispatchEvent(new Event("resize")), 300);
    } finally { loading = false; dirty = false; }
  }

  async function save() {
    clearTimeout(timer); if (!cur || !wb || !dirty || !me.canWrite) return;
    const id = cur.id; dirty = false; status("Salvando…");
    try {
      const data = await pack(wb.save());
      if (data.length > MAX) { dirty = true; status("Planilha grande demais para salvar (limite ≈ 1 MB compactada).", true); return; }
      saved = data;
      await updateDoc(doc(db, "sheets", id), { data, by: nick, byUid: me.uid, ts: serverTimestamp() });
      if (cur?.id === id) status("Salvo ✓");
    } catch (e) { dirty = true; fail(e); }
  }

  async function openSheet(id) {
    const d = docs.find((x) => x.id === id); if (!d) return;
    const mine = ++opening; cur = { id, name: d.name }; err = "";
    root.classList.add("editing"); back.hidden = false; h1.hidden = true; title.hidden = false; title.value = d.name || ""; title.disabled = !me.canWrite; status("Carregando…");
    q(".load").style.display = "grid";
    try {
      const snap = d.data ? await unpack(d.data) : null; saved = d.data || "";
      await show(snap); if (mine !== opening) return;
      q(".load").style.display = "none"; status(me.canWrite ? "Salvo ✓" : "Somente leitura");
    } catch (e) { fail(e); }
  }
  async function closeSheet() { await save(); if (dirty) return; cur = null; root.classList.remove("editing"); back.hidden = true; h1.hidden = false; title.hidden = true; status(""); drawList(); }

  back.onclick = closeSheet;
  title.onchange = async () => { const n = title.value.trim(); if (cur && n && n !== cur.name) { cur.name = n; try { await updateDoc(doc(db, "sheets", cur.id), { name: n, by: nick, byUid: me.uid, ts: serverTimestamp() }); } catch (e) { fail(e); } } };
  q(".close").onclick = async () => { await save(); root.classList.remove("open"); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root.classList.contains("open") && !cur) root.classList.remove("open"); });
  addEventListener("beforeunload", () => { if (dirty) save(); });

  onSnapshot(query(collection(db, "sheets"), orderBy("ts", "desc")), async (s) => {
    docs = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    for (const c of s.docChanges()) {
      if (!cur || c.doc.id !== cur.id) continue;
      if (c.type === "removed") { await closeSheet(); err = "Essa planilha foi excluída."; drawList(); continue; }
      const d = c.doc.data({ serverTimestamps: "estimate" });
      if (d.name && d.name !== cur.name) { cur.name = d.name; if (document.activeElement !== title) title.value = d.name; }
      if (c.doc.metadata.hasPendingWrites || d.byUid === me.uid || !d.data || d.data === saved) continue; // my own save
      if (dirty) { status(`@${d.by} salvou uma versão; o seu próximo salvamento a substitui.`, true); continue; }
      try { saved = d.data; const snap = await unpack(d.data); await show(snap); status(`Atualizado por @${d.by}`); } catch (e) { fail(e); }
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
