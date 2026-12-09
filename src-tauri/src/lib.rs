mod engine_bridge;

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            engine_bridge::init(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            engine_bridge::engine_info,
            engine_bridge::engine_preflop,
            engine_bridge::engine_analyze,
            engine_bridge::engine_top_range,
            engine_bridge::engine_decide,
            engine_bridge::engine_decide_cancel,
            engine_bridge::engine_decide_progress,
        ])
        .run(tauri::generate_context!())
        .expect("error while running HU PLO Lab");
}
