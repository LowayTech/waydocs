//! Web account actions shared by desktop and phone settings.
use crate::design::Button;

#[cfg(target_family = "wasm")]
pub(crate) fn sign_out() -> Option<Button> {
    use wasm_bindgen::{JsCast, JsValue};
    let window = web_sys::window()?;
    let leave = js_sys::Reflect::get(&window, &"LOWAY_SIGN_OUT".into()).ok()?.dyn_into::<js_sys::Function>().ok()?;
    Some(Button::outline("loway-sign-out").label("Sair da conta")
        .on_click(move |_, _, cx| {
            cx.stop_propagation();
            let _ = leave.call0(&JsValue::UNDEFINED);
        }))
}

#[cfg(not(target_family = "wasm"))]
pub(crate) fn sign_out() -> Option<Button> { None }
