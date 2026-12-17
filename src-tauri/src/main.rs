#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// A path is always chosen by the person at the native file dialog.
/// No directory read or write command is exposed to the webview.
#[tauri::command]
async fn save_experiment(name: String, payload: String) -> Result<bool, String> {
    if name.is_empty()
        || name.len() > 160
        || name.contains("..")
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    {
        return Err("Invalid file name".to_string());
    }
    let ext = name.rsplit('.').next().unwrap_or_default();
    if !matches!(
        ext,
        "csv" | "json" | "vtk" | "ply" | "ppm" | "pgm" | "obj" | "stl" | "gltf" | "urdf" | "xml"
    ) {
        return Err("Unsupported export format".to_string());
    }
    let dialog = rfd::AsyncFileDialog::new()
        .set_title("保存实验数据")
        .add_filter(ext, &[ext])
        .set_file_name(&name);
    if let Some(file) = dialog.save_file().await {
        file.write(payload.as_bytes())
            .await
            .map_err(|err| err.to_string())?;
        Ok(true)
    } else {
        Ok(false)
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![save_experiment])
        .run(tauri::generate_context!())
        .expect("Reality Engine desktop runtime failed");
}
