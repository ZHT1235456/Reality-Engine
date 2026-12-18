#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod transfer;
use tauri::ipc::{InvokeBody, Request};
use tauri::State;
use transfer::{extension, Transfers};

#[tauri::command]
async fn save_begin(
    name: String,
    saves: State<'_, Transfers>,
    window: tauri::Window,
) -> Result<Option<u32>, String> {
    let ext = extension(&name)?;
    let file = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("保存实验数据")
        .add_filter(ext, &[ext])
        .set_file_name(&name)
        .save_file()
        .await;
    match file {
        Some(selected) => saves.begin(selected.path(), ext).map(Some),
        None => Ok(None),
    }
}

#[tauri::command]
fn save_chunk(request: Request<'_>, saves: State<'_, Transfers>) -> Result<(), String> {
    match request.body() {
        InvokeBody::Raw(bytes) => saves.push(bytes),
        _ => Err("需要二进制导出数据".into()),
    }
}

#[tauri::command]
async fn save_end(
    id: u32,
    commit: bool,
    count: u32,
    bytes: u64,
    saves: State<'_, Transfers>,
) -> Result<(), String> {
    saves.finish(id, commit, count, bytes)
}

fn main() {
    tauri::Builder::default()
        .manage(Transfers::default())
        .invoke_handler(tauri::generate_handler![save_begin, save_chunk, save_end])
        .run(tauri::generate_context!())
        .expect("Reality Engine desktop runtime failed");
}
