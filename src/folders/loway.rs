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
