//! Português (Brasil) interface strings, mirroring `src/l10n/strings/`.
mod shell;
mod folders;
mod editor;
mod table;
mod board;
mod sync;
mod files;
mod mobile_web;
mod agent;
mod design;
mod core;
mod common;

pub(super) const ALL: [&[(&str, &str)]; 12] = [
    common::STRINGS,
    shell::STRINGS,
    folders::STRINGS,
    editor::STRINGS,
    table::STRINGS,
    board::STRINGS,
    sync::STRINGS,
    files::STRINGS,
    mobile_web::STRINGS,
    agent::STRINGS,
    design::STRINGS,
    core::STRINGS,
];
