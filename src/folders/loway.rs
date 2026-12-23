//! Waydocs actions for the Quiet creation menu.
use js_sys::{Function, Reflect};
use wasm_bindgen::{JsCast, JsValue};

/// The team panel installs this callback only for members allowed to write.
fn sheet_creator() -> Option<Function> {
    let window = web_sys::window()?;
    Reflect::get(&window, &"LOWAY_CREATE_SHEET".into()).ok()?.dyn_into().ok()
}

pub(crate) fn can_create_sheet() -> bool { sheet_creator().is_some() }

pub(crate) fn create_sheet() {
    if let Some(create) = sheet_creator() { let _ = create.call0(&JsValue::UNDEFINED); }
}

/// The panel installs its callback once the account is in.
pub(crate) fn ai_button() -> Option<crate::design::Button> {
    use crate::ui::TipExt;
    let toggle = Reflect::get(&web_sys::window()?.into(), &"LOWAY_TOGGLE_AI".into()).ok()?.dyn_into::<Function>().ok()?;
    let tip = if crate::l10n::lang() == crate::l10n::Lang::Pt { "IA" } else { "AI" };
    Some(crate::ui::header_icon("loway-ai", "loway-ai").has_popup().tip(tip, None)
        .on_click(move |_, _, cx| {
            cx.stop_propagation();
            let _ = toggle.call0(&JsValue::UNDEFINED);
        }))
}

pub(crate) fn team_button() -> Option<crate::design::Button> {
    use crate::ui::TipExt;
    let window = web_sys::window()?;
    let toggle = Reflect::get(&window, &"LOWAY_TOGGLE_TEAM".into()).ok()?.dyn_into::<Function>().ok()?;
    let count = Reflect::get(&window, &"LOWAY_ONLINE".into()).ok().and_then(|v| v.as_f64());
    let button = crate::ui::header_icon("loway-team", "loway-team").has_popup();
    let button = match count {
        Some(n) => button.label(format!("• {n}")),
        None => button,
    };
    Some(button.tip("Equipe", None)
        .on_click(move |_, _, cx| {
            cx.stop_propagation();
            let _ = toggle.call0(&JsValue::UNDEFINED);
        }))
}
