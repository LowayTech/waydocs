//! Waydocs shares the contents of the bin and the restore fields only.
//! Quiet format 6 stores these fields alongside unrelated device preferences.
//! Project each item into a separate shard so simultaneous deletions don't
//! overwrite the other editor's index or expose the rest of the device file.
use super::{get, set, vfs, Array, JsValue, Object, Path, Uint8Array, TOPS};
use serde_json::{Value, json};

fn valid_id(s: &str) -> bool { s.len() == 36 && uuid::Uuid::try_parse(s).is_ok() }

pub(super) fn payload(path: &str) -> bool {
    let Some(rest) = path.strip_prefix(".quiet/trash/") else { return false };
    let entry = rest.split('/').next().unwrap_or_default();
    valid_id(entry.split('.').next().unwrap_or_default()) && !entry.ends_with(".tmp")
}

fn shard(name: &str) -> bool {
    name.strip_suffix(".json").is_some_and(|s| s.len() == 2 && u8::from_str_radix(s, 16).is_ok_and(|n| n < 64))
}

fn record(id: &str, fields: &Value) -> Option<Vec<u8>> {
    let mut kept = serde_json::Map::new();
    for key in ["trashed", "purged"] {
        if let Some(pair) = fields.get(key).and_then(Value::as_array)
            && pair.len() == 2 && pair[1].is_u64() {
            kept.insert(key.into(), Value::Array(pair.clone()));
        }
    }
    if kept.is_empty() { return None }
    serde_json::to_vec(&json!({"v":1,"items":{(id):kept}})).ok()
}

pub(super) fn export(p: &Path, out: &Array) {
    let Some(rel) = p.to_str().and_then(|s| s.strip_prefix('/')) else { return };
    let Some((top, tail)) = rel.split_once("/.quiet/meta/") else { return };
    let Some((device, name)) = tail.split_once('/') else { return };
    if !shard(name) || !TOPS.with(|t| t.borrow().contains(top)) || device != fdl_core::device::device().id { return }
    let Some(data) = vfs::read(p).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { return };
    let Some(items) = data["items"].as_object() else { return };
    for (id, fields) in items {
        if !valid_id(id) { continue }
        let Some(bytes) = record(id, fields) else { continue };
        let o = Object::new();
        set(&o, "path", &format!("{top}/.quiet/meta/waydocs-{id}/{name}").into());
        set(&o, "bytes", &Uint8Array::from(&bytes[..]));
        out.push(&o);
    }
}

// Never accept a whole device file, even from an authenticated sender.
pub(super) fn receive(rel: &str, f: &JsValue) {
    let Some((top, tail)) = rel.split_once("/.quiet/meta/waydocs-") else { return };
    let Some((id, name)) = tail.split_once('/') else { return };
    if !valid_id(id) || !shard(name) || top.starts_with('.') || top.contains('/') || top.is_empty() { return }
    let p = Path::new("/").join(rel);
    if get(f, "deleted").is_truthy() { let _ = vfs::remove_file(&p); return }
    let bytes = get(f, "bytes");
    if bytes.is_null() || bytes.is_undefined() { return }
    let Ok(data) = serde_json::from_slice::<Value>(&Uint8Array::new(&bytes).to_vec()) else { return };
    if let Some(b) = record(id, &data["items"][id]) {
        if let Some(parent) = p.parent() { let _ = vfs::create_dir_all(parent); }
        vfs::seed(&p, b);
    }
}
