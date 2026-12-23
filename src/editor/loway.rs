//! Waydocs: the AI in the page's right-click menu. The rows open the panel (loway/web/loway-ai.js)
//! or run one of its actions on the selection; with only a caret, on the paragraph clicked, selected first
//! so that the answer can take its place.
use super::ctxmenu::act_row;
use super::view::{CtxKind, Editor};
use super::core::{Pos, Selection};
use crate::design::MenuItem;
use gpui::Context;
use js_sys::{Function, Reflect};
use wasm_bindgen::{JsCast, JsValue};

/// The panel installs its callback once the account is in.
fn quick() -> Option<Function> { Reflect::get(&web_sys::window()?.into(), &"LOWAY_AI_QUICK".into()).ok()?.dyn_into().ok() }

pub(super) fn ai_rows(e: &Editor, kind: CtxKind, cx: &Context<Editor>) -> Vec<MenuItem> {
    let Some(run) = quick() else { return Vec::new() };
    let pt = crate::l10n::lang() == crate::l10n::Lang::Pt;
    let row = |id: &'static str, icon: &'static str, label: &'static str, action: &'static str, option: &'static str| {
        let run = run.clone();
        act_row(cx, id, icon, label, move |e, _, _| {
            if !action.is_empty() && kind == CtxKind::Caret { e.select_paragraph(); }
            let _ = run.call2(&JsValue::UNDEFINED, &action.into(), &option.into());
        })
    };
    let mut rows = vec![row("ctx-ai", "", if pt { "Abrir chat da IA" } else { "Open AI Chat" }, "", "")
        .leading(crate::design::icon("loway-ai", 16., crate::design::color::foreground()))];
    match kind {
        CtxKind::Selection => rows.extend([
            row("ctx-ai-improve", "pen-line", if pt { "Melhorar texto" } else { "Improve Writing" }, "improve", ""),
            row("ctx-ai-fix", "check", if pt { "Corrigir ortografia" } else { "Fix Spelling" }, "fix", ""),
            row("ctx-ai-translate", "globe", if pt { "Traduzir seleção" } else { "Translate Selection" }, "translate", "auto"),
        ]),
        CtxKind::Caret if e.core.text_of(e.core.sel.head.block).is_some_and(|t| !t.text.trim().is_empty()) => rows.extend([
            row("ctx-ai-improve", "pen-line", if pt { "Melhorar parágrafo" } else { "Improve Paragraph" }, "improve", ""),
            row("ctx-ai-fix", "check", if pt { "Corrigir parágrafo" } else { "Fix Paragraph" }, "fix", ""),
        ]),
        CtxKind::ReadOnly { sel: true } => rows.push(row("ctx-ai-translate", "globe", if pt { "Traduzir seleção" } else { "Translate Selection" }, "translate", "auto")),
        _ => {}
    }
    rows
}

impl Editor {
    fn select_paragraph(&mut self) {
        let b = self.core.sel.head.block;
        let Some(len) = self.core.text_of(b).map(|t| t.text.len()) else { return };
        self.core.sel = Selection { anchor: Pos::new(b, 0), head: Pos::new(b, len) };
    }
}
