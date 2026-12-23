//! Waydocs: the window's side of the team panel (loway/web/loway.js).
//! - Every tick the open page is published on `window.LOWAY_NOW` (`{id, path, title, block, snippet}`) for the
//!   presence, and a page the panel asked for (`window.LOWAY_OPEN`, a path or an id) is opened, or
//!   `window.LOWAY_OPEN_FAILED` says it is not here. A page's id is this browser's own (the index is not
//!   shared): between people a page is its path from `/`. `window.LOWAY_DARK` tells the panels drawn in HTML
//!   which look the editor draws.
//! - The notes and project folders are shared through Firestore. A project folder is a top-level folder
//!   of the library in memory (`/Waydocs`, `/<project>`); only those are shared, by path from `/`. What the
//!   editor writes (the vfs journal) goes to `LOWAY_SYNC.push`; what the team wrote comes from
//!   `LOWAY_SYNC.inbox` into the vfs, unjournaled, and the app's own look at the disk (every 2 s) lists it.
//!   A project folder the team made is opened here too, and one the team deleted (or renamed) leaves.
//!   Deleting or renaming a project folder here is noted like any edit (`top_folders::web_project`).
//!   A file one of them renamed is renamed here too (`from`), so an open note goes on under its new name.
//! - `window.LOWAY_FLUSH` saves and sends what is typed, for a page about to go; `window.LOWAY_REOPEN` is the
//!   note (its path) that was open in this tab before it was loaded again.
//! - The interface language follows the account: the one in use is published on `window.LOWAY_LANG_NOW`,
//!   the account's comes in on `window.LOWAY_LANG`, and the browser's copy (`LANG_KEY`) opens the next load.
use crate::app::Workspace; use crate::shell::View;
use crate::l10n::Lang;
use fdl_core::vfs::{self, PathExt};
use gpui::App;
use js_sys::{Array, Function, Object, Reflect, Uint8Array};
use std::cell::{Cell, RefCell};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use wasm_bindgen::{JsCast, JsValue};

thread_local! {
    static JOURNALING: Cell<bool> = const { Cell::new(false) };
    /// Aparência as the page and the editor last agreed on it.
    static THEME: RefCell<Option<String>> = const { RefCell::new(None) };
    /// A picture file came from the team since the last tick: the page may have drawn it as missing before.
    static PICS: Cell<bool> = const { Cell::new(false) };
    static SEEN_TOPS: RefCell<std::collections::HashSet<String>> = RefCell::new(Default::default());
    /// The top-level folders that are shared (by name, from `/`): the default library, then each project folder.
    static TOPS: RefCell<HashSet<String>> = RefCell::new(HashSet::from([fdl_core::store::WEB_NAME.to_string()]));
    /// Project folders that came from the team and are not open here yet.
    static TO_OPEN: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
    /// Project folders the team deleted, still in the sidebar here.
    static TO_CLOSE: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

fn get(o: &JsValue, k: &str) -> JsValue { Reflect::get(o, &k.into()).unwrap_or(JsValue::UNDEFINED) }
fn set(o: &JsValue, k: &str, v: &JsValue) { let _ = Reflect::set(o, &k.into(), v); }

/// Where loway.js keeps the language last chosen here: the preferences live in memory and go with the page.
/// (`.lang2`: the old key held Chinese/English that was only the page's default, never a choice.)
const LANG_KEY: &str = "waydocs.lang2";
const SIDEBAR_KEY: &str = "waydocs.sidebarOpen";
/// Where loway/web/loway-theme.js keeps Aparência: "", "light" or "dark", as `Preferences::appearance`.
const THEME_KEY: &str = "waydocs.theme";

/// The landing, the login and Settings › Appearance are one choice: what changed on one side goes to
/// the other. True when the page's was just taken.
fn sync_theme(window: &web_sys::Window, cx: &mut App) -> bool {
    let Some(s) = window.local_storage().ok().flatten() else { return false };
    let stored = s.get_item(THEME_KEY).ok().flatten().filter(|v| matches!(v.as_str(), "" | "light" | "dark"));
    let ours = crate::prefs::prefs().appearance;
    let seen = THEME.with(|t| t.borrow().clone());
    // chosen on the page since the last look (or before this visit): the editor follows it
    if let Some(theirs) = stored.filter(|v| seen.as_ref() != Some(v)) {
        THEME.with(|t| *t.borrow_mut() = Some(theirs.clone()));
        if theirs == ours { return false }
        if let Err(e) = crate::prefs::set(|p| p.appearance = theirs, cx) { log::warn!("waydocs: appearance: {e}") }
        return true;
    }
    // chosen in Settings, or never kept: the page follows
    if seen.as_ref() != Some(&ours) {
        let _ = s.set_item(THEME_KEY, &ours);
        THEME.with(|t| *t.borrow_mut() = Some(ours));
    }
    false
}

// Waydocs runs without Quiet Cloud's window snapshots. Only an explicit
// close should hide the sidebar on startup, even if storage is unavailable.
pub(super) fn sidebar_open() -> bool {
    crate::web_state::storage().and_then(|s| s.get_item(SIDEBAR_KEY).ok().flatten()).as_deref() != Some("false")
}

pub(super) fn remember_sidebar(open: bool) {
    if !crate::platform::web_client() && let Some(s) = crate::web_state::storage() {
        let _ = s.set_item(SIDEBAR_KEY, if open { "true" } else { "false" });
    }
}

pub fn use_lang(l: Lang, cx: &mut App) {
    if let Some(s) = web_sys::window().and_then(|w| w.local_storage().ok()).flatten() { let _ = s.set_item(LANG_KEY, l.code()); }
    if let Err(e) = crate::prefs::set(|p| p.set_lang(l), cx) { log::warn!("waydocs: language: {e}") }
}

/// The HTML panels (team, AI) outlive the canvas view that opened them.
pub(super) fn close_team_panel() {
    let Some(window) = web_sys::window() else { return };
    for name in ["LOWAY_CLOSE_TEAM", "LOWAY_CLOSE_AI"] {
        if let Some(close) = get(&window, name).dyn_ref::<Function>() { let _ = close.call0(&JsValue::UNDEFINED); }
    }
}

/// A project folder made here: shared from now on.
pub fn register_top(name: &str) { TOPS.with(|t| { t.borrow_mut().insert(name.to_string()); }); }

#[path = "loway_trash.rs"]
mod trash;

/// Not shared: the preferences and local state of each browser, the page's own files.
fn shared(rel: &str) -> bool {
    // (`.tmp`: a file half written, renamed into place right after)
    if rel.split('/').any(|c| matches!(c, "" | "." | ".." | ".web") || c.starts_with(".lock") || c.ends_with(".tmp")) { return false }
    if !rel.split('/').any(|c| c == ".quiet") { return true }
    rel.split_once('/').is_some_and(|(top, rest)| !top.starts_with('.') && trash::payload(rest) && !rest[7..].contains("/.quiet/"))
}

/// `p`'s path from `/` when it is inside a shared top-level folder.
fn rel_of(p: &Path) -> Option<String> {
    let r = p.strip_prefix("/").ok()?;
    let s = r.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/");
    let top = s.split('/').next()?;
    (TOPS.with(|t| t.borrow().contains(top)) && shared(&s)).then_some(s)
}

/// `id`, a page of one project folder, into another one (`top`; the project folder itself renamed is this too), so
/// the page open here is saved where it is now.
fn follow_across(w: &mut Workspace, id: &str, old: &Path, new: &Path, top: &str, win: &mut gpui::Window, cx: &mut gpui::Context<Workspace>) -> bool {
    // a project folder that came just now is opened first (the others: `tick`)
    if TO_OPEN.with(|o| { let mut o = o.borrow_mut(); let n = o.len(); o.retain(|t| t != top); o.len() != n }) { w.add_top_quietly(&Path::new("/").join(top), win, cx); }
    let (Some(a), Some(b), Some(dir)) = (w.store.folder_of_path(old), w.store.folder_of_path(new), new.parent()) else { return false };
    let within = dir.strip_prefix(Path::new("/").join(top)).map(|r| r.to_string_lossy().into_owned()).unwrap_or_default();
    let folder = |w: &Workspace| w.entries.iter().find(|e| e.meta.folder.is_some() && e.meta.rel == within && w.store.top_of(&e.id).as_deref() == Some(b.as_str())).map(|e| e.id.clone());
    let parent = if within.is_empty() { None } else {
        // (a folder that came along is not listed yet)
        if folder(w).is_none() { let rows = w.store.list(); w.entries.set(rows); }
        let Some(p) = folder(w) else { return false };
        Some(p)
    };
    if let Err(e) = w.store.move_across(&a, &b, id, parent.as_deref(), crate::store::Place::Before(None)) { log::warn!("waydocs: {} → {}: {e}", old.display(), new.display()); return false }
    w.moved_open_document(id, &a, &b);
    let rows = w.store.list(); w.entries.set(rows);
    w.sort(cx); w.sync_sub_pages(cx);
    true
}

/// A file the team renamed from `from` to `rel` (both from `/`): renamed in the library, so its page keeps its
/// id and an open editor, with what is typed in it, goes on under the new name. False when it can't be (not
/// here, the name taken): the caller writes the new one and drops the old.
fn follow_move(w: &mut Workspace, from: &str, rel: &str, win: &mut gpui::Window, cx: &mut gpui::Context<Workspace>) -> bool {
    let (Some((top, _)), Some((new_top, inside))) = (from.split_once('/'), rel.split_once('/')) else { return false };
    let (old, new) = (Path::new("/").join(from), Path::new("/").join(rel));
    if !old.fs_is_file() || new.fs_exists() { return false }
    let Some(id) = w.entries.iter().find(|e| e.meta.folder.is_none() && w.store.file_path(&e.id).is_some_and(|p| p == old)).map(|e| e.id.clone()) else { return false };
    if let Some(d) = new.parent() { let _ = vfs::create_dir_all(d); }
    if top != new_top && !follow_across(w, &id, &old, &new, new_top, win, cx) { return false }
    let meta = match w.store.with(Some(&id), |s| s.follow_outside_move(&id, inside)) { Ok(m) => m, Err(e) => { log::warn!("waydocs: {from} → {rel}: {e}"); return false } };
    let meta = w.store.as_row(&id, meta);
    // a Markdown file's title is its name; a DocxXML page's comes with its text
    let title = new.file_stem().filter(|_| meta.named_by_file()).map(|s| s.to_string_lossy().into_owned());
    if let Some(e) = w.entries.edit().iter_mut().find(|e| e.id == id) {
        e.meta = meta;
        if let Some(t) = &title { e.title = t.clone(); }
    }
    if let Some(t) = title {
        if w.current.as_deref() == Some(id.as_str()) && let Some(ed) = w.editor.clone() { ed.update(cx, |e, cx| e.receive_file_title(&t, cx)); }
        for ed in w.parked_editors(&id) { ed.update(cx, |e, cx| e.receive_file_title(&t, cx)); }
    }
    cx.notify();
    true
}

/// What the team wrote, into the vfs. True when something came.
fn take_inbox(sync: &JsValue, w: &mut Workspace, win: &mut gpui::Window, cx: &mut gpui::Context<Workspace>) -> bool {
    let inbox = get(sync, "inbox");
    let Some(list) = inbox.dyn_ref::<Array>() else { return false };
    if list.length() == 0 { return false }
    let items: Vec<JsValue> = list.iter().collect();
    list.set_length(0);
    let root = Path::new("/");
    vfs::unjournaled(|| for f in &items {
        let Some(rel) = get(f, "path").as_string() else { continue };
        if !shared(&rel) { trash::receive(&rel, f); continue }
        if matches!(rel.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).as_deref(), Some("jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp")) { PICS.with(|p| p.set(true)); }
        let (dir, deleted) = (get(f, "dir").is_truthy(), get(f, "deleted").is_truthy());
        // a project folder the team made: shared here too, and opened below. A bare file at the top is nobody's folder.
        let mut parts = rel.split('/');
        let top = parts.next().unwrap_or_default().to_string();
        let nested = parts.next().is_some();
        if !deleted && (dir || nested) && !top.starts_with('.') {
            let new = TOPS.with(|t| t.borrow_mut().insert(top.clone()));
            if new { TO_OPEN.with(|o| o.borrow_mut().push(top.clone())); }
        }
        if !TOPS.with(|t| t.borrow().contains(&top)) { continue }
        // a project folder the team deleted: it leaves the sidebar first (tick), then the vfs
        if deleted && !nested && top != fdl_core::store::WEB_NAME {
            TOPS.with(|t| t.borrow_mut().remove(&top));
            TO_OPEN.with(|o| o.borrow_mut().retain(|n| n != &top));
            TO_CLOSE.with(|c| c.borrow_mut().push(top));
            continue
        }
        let p = root.join(&rel);
        if let Some(from) = get(f, "from").as_string() && !follow_move(w, &from, &rel, win, cx) && shared(&from) {
            // (without a text of its own, it keeps the one it had)
            if get(f, "bytes").is_null() && !p.fs_exists() && let Ok(had) = vfs::read(root.join(&from)) { if let Some(d) = p.parent() { let _ = vfs::create_dir_all(d); } vfs::seed(&p, had); }
            let _ = vfs::remove_file(root.join(&from));
        }
        if deleted { if p.fs_is_dir() { let _ = vfs::remove_dir_all(&p); } else { let _ = vfs::remove_file(&p); } }
        else if dir { let _ = vfs::create_dir_all(&p); }
        else {
            let bytes = get(f, "bytes");
            if bytes.is_null() || bytes.is_undefined() { continue }
            let bytes = Uint8Array::new(&bytes).to_vec();
            if vfs::read(&p).ok().as_deref() == Some(&bytes[..]) { continue }
            if let Some(d) = p.parent() { let _ = vfs::create_dir_all(d); }
            vfs::seed(&p, bytes);
        }
    });
    true
}

/// What the editor wrote since the last look, to Firestore.
fn send_edits(sync: &JsValue) {
    fn under(d: &Path, out: &mut Vec<PathBuf>) { for e in vfs::read_dir(d).into_iter().flatten().flatten() { let p = e.path(); if p.fs_is_dir() { under(&p, out) } out.push(p) } }
    let mut journal: Vec<PathBuf> = vfs::take_journal().into_iter().filter(|p| p.as_path() != Path::new("/")).collect();
    let mut inner = Vec::new();
    for d in journal.iter().filter(|p| p.fs_is_dir()) { under(d, &mut inner) }
    journal.extend(inner);
    journal.sort(); journal.dedup();
    let out = Array::new();
    for p in journal {
        let Some(rel) = rel_of(&p) else { trash::export(&p, &out); continue };
        let o = Object::new();
        set(&o, "path", &rel.into());
        if p.fs_is_dir() { set(&o, "dir", &true.into()); }
        else if let Ok(b) = vfs::read(&p) { set(&o, "bytes", &Uint8Array::from(&b[..])); }
        else if !p.fs_exists() { set(&o, "bytes", &JsValue::NULL); }
        else { continue }
        out.push(&o);
    }
    if out.length() == 0 { return }
    if let Ok(push) = get(sync, "push").dyn_into::<Function>() { let _ = push.call1(sync, &out); }
}

/// The page is about to go: what is typed is saved, and all that was written handed to `LOWAY_SYNC.push`.
fn leave(cx: &mut App) {
    let Some(sync) = web_sys::window().map(|w| get(&w, "LOWAY_SYNC")).filter(|s| s.is_object()) else { return };
    let Some(handle) = cx.windows().into_iter().find_map(|w| crate::app::Win::of(w, cx)) else { return };
    if !JOURNALING.with(Cell::get) { return }
    let _ = handle.update(cx, |w: &mut Workspace, _, cx| { w.flush(cx); w.settle_tree_writes(cx); });
    send_edits(&sync);
}

pub fn tick(cx: &mut App) {
    let Some(window) = web_sys::window() else { return };
    let Some(handle) = cx.windows().into_iter().find_map(|w| crate::app::Win::of(w, cx)) else { return };
    if get(&window, "LOWAY_ONLINE_CHANGED").is_truthy() {
        set(&window, "LOWAY_ONLINE_CHANGED", &JsValue::FALSE);
        cx.refresh_windows();
    }
    if get(&window, "LOWAY_FLUSH").is_undefined() {
        let app = cx.to_async();
        let f = wasm_bindgen::closure::Closure::<dyn Fn()>::new(move || app.update(leave));
        set(&window, "LOWAY_FLUSH", f.as_ref());
        f.forget();
    }
    let open = get(&window, "LOWAY_OPEN").as_string().filter(|s| !s.is_empty());
    if open.is_some() { set(&window, "LOWAY_OPEN", &JsValue::NULL); }
    // the look the editor draws, for the panels drawn in HTML (loway/web/quiet-ui.css)
    // (not in the tick that takes the page's choice: the editor redraws after it)
    if !sync_theme(&window, cx) { set(&window, "LOWAY_DARK", &crate::theme::dark().into()); }
    // the account's language, once; its strings come first (`l10n::load`)
    // (not applied: the page opens in Portuguese, src/web.rs; a language picked in Settings lasts the session)
    if get(&window, "LOWAY_LANG").as_string().is_some() { set(&window, "LOWAY_LANG", &JsValue::NULL); }
    let lang_now = crate::l10n::lang().code();
    set(&window, "LOWAY_LANG_NOW", &lang_now.into());
    if let Some(s) = window.local_storage().ok().flatten()
        && s.get_item(LANG_KEY).ok().flatten().as_deref() != Some(lang_now) { let _ = s.set_item(LANG_KEY, lang_now); }

    // the library shared with the team, once the first answer from Firestore is in
    let sync = get(&window, "LOWAY_SYNC");
    let mut arrived = false;
    if sync.is_object() {
        if get(&sync, "canWrite").is_truthy() { fdl_core::top_folders::set_web_shared(); }
        // what was saved here goes first: the others' version of the same note, taken now, would write over it unseen
        if get(&sync, "ready").is_truthy() && JOURNALING.with(Cell::get) { send_edits(&sync); }
        arrived = handle.update(cx, |w: &mut Workspace, win, cx| take_inbox(&sync, w, win, cx)).unwrap_or(false);
        if get(&sync, "ready").is_truthy() && !JOURNALING.with(|j| j.replace(true)) { vfs::journal(true); }
    }

    let _ = handle.update(cx, |w: &mut Workspace, win, cx| {
        for top in TO_OPEN.with(|o| std::mem::take(&mut *o.borrow_mut())) { w.add_top_quietly(&Path::new("/").join(top), win, cx); }
        // closed without saving what is open there: a save would write the folder again, for everyone
        let gone = TO_CLOSE.with(|c| std::mem::take(&mut *c.borrow_mut()));
        if !gone.is_empty() {
            vfs::unjournaled(|| for top in &gone {
                let dir = Path::new("/").join(top);
                if let Some(key) = w.store.top_keys_dirs().into_iter().find(|(_, d)| d == &dir).map(|(k, _)| k) { let _ = w.store.remove_folder(&key); }
                if dir.fs_is_dir() { let _ = vfs::remove_dir_all(&dir); }
            });
            w.tops_changed(cx);
        }
        // each project folder shows up open the first time it is seen (later folding is the reader's)
        for (key, _) in w.store.top_keys_dirs() {
            if SEEN_TOPS.with(|s| s.borrow_mut().insert(key.clone())) {
                let row = crate::shared_store::top_row(&key);
                w.sidebar.update(cx, |s, _| s.expanded.insert(row));
                cx.notify();
            }
        }
        if let Some(asked) = open {
            let id = w.entries.iter().find(|e| e.meta.folder.is_none() && (e.id == asked || path_of(w, &e.id).as_deref() == Some(asked.as_str()))).map(|e| e.id.clone());
            match id { Some(id) => { w.open_in(&id, crate::shell::OpenIn::Here, win, cx); } None => set(&window, "LOWAY_OPEN_FAILED", &true.into()) }
        }
        // the note this tab had before it was loaded again, unless one was opened meanwhile
        if let Some(path) = get(&window, "LOWAY_REOPEN").as_string() {
            let id = w.entries.iter().find(|e| e.meta.folder.is_none() && w.store.file_path(&e.id).and_then(|p| rel_of(&p)).as_deref() == Some(path.as_str())).map(|e| e.id.clone());
            let busy = w.view == View::Doc && w.current.is_some();
            if busy || id.is_some() { set(&window, "LOWAY_REOPEN", &JsValue::NULL); }
            if !busy && let Some(id) = id { w.open_in(&id, crate::shell::OpenIn::Here, win, cx); }
        }
        publish_here(&window, w, cx);
        ai_bridge(&window, w, win, cx);
        if arrived {
            if PICS.with(|p| p.replace(false)) && let Some(ed) = w.editor.as_ref() { ed.update(cx, |e, cx| e.images_arrived(cx)); }
            crate::disk_poll::poke();
            cx.notify();
        }
    });
}

/// The AI panel (loway/web/loway-ai.js) and the open page. `LOWAY_AI_ASK = n` is answered on
/// `LOWAY_AI_TEXT` ({n, id, path, title, selection, text, editable}; no id without a page that holds text);
/// `LOWAY_AI_PUT = {n, id, text, was?}` writes in the page, answered on `LOWAY_AI_DONE` ({n, error}).
fn ai_bridge(window: &web_sys::Window, w: &mut Workspace, win: &mut gpui::Window, cx: &mut gpui::Context<Workspace>) {
    let page = match (w.view, w.current.as_ref()) { (View::Doc, Some(id)) => w.editor.clone().map(|e| (id.clone(), e)), _ => None };
    let ask = get(window, "LOWAY_AI_ASK");
    if ask.is_truthy() {
        set(window, "LOWAY_AI_ASK", &JsValue::NULL);
        let o = Object::new();
        set(&o, "n", &ask);
        if let Some((id, ed)) = &page && let Some((selection, text)) = ed.read(cx).ai_context() {
            let title = w.entries.iter().find(|e| &e.id == id).map(|e| crate::l10n::display_title(&e.title)).unwrap_or_default();
            set(&o, "id", &id.into()); set(&o, "title", &title.into());
            if let Some(p) = path_of(w, id) { set(&o, "path", &p.into()); }
            set(&o, "selection", &selection.into()); set(&o, "text", &text.into());
            set(&o, "editable", &(!ed.read(cx).read_only).into());
        }
        set(window, "LOWAY_AI_TEXT", &o);
    }
    let put = get(window, "LOWAY_AI_PUT");
    if put.is_truthy() {
        set(window, "LOWAY_AI_PUT", &JsValue::NULL);
        let (id, text, was) = (get(&put, "id").as_string(), get(&put, "text").as_string().unwrap_or_default(), get(&put, "was").as_string());
        let done = match page {
            Some((open, ed)) if id.as_deref() == Some(open.as_str()) => ed.update(cx, |e, cx| e.ai_insert(&text, was.as_deref(), win, cx)),
            _ => Err("closed"),
        };
        let o = Object::new();
        set(&o, "n", &get(&put, "n"));
        set(&o, "error", &done.err().map_or(JsValue::NULL, JsValue::from));
        set(window, "LOWAY_AI_DONE", &o);
    }
}

/// Page `id` as the whole team knows it: its path from `/`, None outside the shared folders.
fn path_of(w: &Workspace, id: &str) -> Option<String> { w.store.file_path(id).and_then(|p| rel_of(&p)) }

/// Between two `tick`s (src/web.rs runs this every 40 ms): only where this page's caret and the
/// others' carets and pointers are, and only while someone else is on the same note
/// (`LOWAY_PEERS` not empty, or `LOWAY_POINTERS`), so their tags follow at once.
pub fn fast_tick(cx: &mut App) {
    let Some(window) = web_sys::window() else { return };
    let busy = get(&window, "LOWAY_POINTERS").is_truthy() || get(&window, "LOWAY_PEERS").dyn_ref::<Array>().is_some_and(|a| a.length() > 0);
    if !busy { return }
    let Some(handle) = cx.windows().into_iter().find_map(|w| crate::app::Win::of(w, cx)) else { return };
    let _ = handle.update(cx, |w: &mut Workspace, _, cx| publish_here(&window, w, cx));
}

/// `window.LOWAY_NOW` (the open page, the caret, the visible blocks' rectangles for the pointers)
/// and `window.LOWAY_RECTS` (where the others' carets fall on this screen).
fn publish_here(window: &web_sys::Window, w: &Workspace, cx: &App) {
    let (id, title) = match (w.view, w.current.as_ref()) {
        (View::Doc, Some(id)) => (id.clone(), w.entries.iter().find(|e| &e.id == id).map(|e| crate::l10n::display_title(&e.title)).unwrap_or_default()),
        _ => (String::new(), String::new()),
    };
    let has = !id.is_empty();
    let o = Object::new();
    if let Some(p) = path_of(w, &id) { set(&o, "path", &p.into()); }
    set(&o, "id", &id.into());
    set(&o, "title", &title.into());
    // where in the page the caret is: the block's place and its first words
    if let Some((unit, off, text)) = w.editor.as_ref().filter(|_| has).and_then(|e| e.read(cx).caret_snippet()) {
        set(&o, "block", &unit.into());
        set(&o, "off", &off.into());
        set(&o, "snippet", &text.into());
    }
    // Share only local geometry with the pointer overlay. Block IDs are local
    // to this editor, so use the same document order as the peer carets.
    if has && get(window, "LOWAY_POINTERS").is_truthy() && let Some(ed) = w.editor.as_ref() {
        let editor = ed.read(cx);
        if !editor.board_file && !editor.table_file {
            let bounds = editor.block_bounds.borrow();
            let mut rows = Vec::with_capacity(bounds.len() * 5);
            for (index, unit) in editor.core.units().iter().enumerate() {
                if let Some(b) = bounds.get(&unit.id) {
                    rows.extend([index as f32, f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height)]);
                }
            }
            set(&o, "rows", &js_sys::Float32Array::from(rows.as_slice()).into());
        }
    }
    set(window, "LOWAY_NOW", &o);
    // where the others' carets (`window.LOWAY_PEERS`: [{uid, block, off}]) fall on this screen, for their name tags
    let rects = Array::new();
    if has && let Some(ed) = w.editor.as_ref() && let Some(list) = get(window, "LOWAY_PEERS").dyn_ref::<Array>() {
        let peers: Vec<JsValue> = list.iter().collect();
        let at: Vec<(u32, u32)> = peers.iter().map(|p| (get(p, "block").as_f64().unwrap_or(0.0).max(0.0) as u32, get(p, "off").as_f64().unwrap_or(0.0).max(0.0) as u32)).collect();
        for (p, r) in peers.iter().zip(ed.read(cx).peer_rects(&at)) {
            let Some([x, y, h]) = r else { continue };
            let q = Object::new();
            set(&q, "uid", &get(p, "uid")); set(&q, "x", &x.into()); set(&q, "y", &y.into()); set(&q, "h", &h.into());
            rects.push(&q);
        }
    }
    set(window, "LOWAY_RECTS", &rects);
}
