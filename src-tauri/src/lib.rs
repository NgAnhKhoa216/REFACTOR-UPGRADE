//! Lớp Tauri: chỉ nhận lệnh từ giao diện, kiểm tra quyền và gọi `ttbill-core`.
//! Không có logic nghiệp vụ ở đây.

use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Manager as _, State};
use ttbill_core::{
    auth::{self, Manager},
    backup, employees, entries, export, import, model, settings, shifts, Store,
};

/// Phiên quản lý tự khóa sau 15 phút không thao tác.
const MANAGER_IDLE: Duration = Duration::from_secs(15 * 60);

struct AppState {
    store: Mutex<Store>,
    manager: Mutex<Option<(Manager, Instant)>>,
    startup_warnings: Vec<String>,
}

type R<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

impl AppState {
    fn store(&self) -> R<std::sync::MutexGuard<'_, Store>> {
        self.store.lock().map_err(|_| "Database đang bận, thử lại.".to_string())
    }

    /// Lấy quyền quản lý hiện tại; hết hạn hoặc chưa mở khóa thì từ chối.
    fn manager(&self) -> R<Manager> {
        let mut g = self.manager.lock().map_err(err)?;
        match g.as_mut() {
            Some((m, last)) if last.elapsed() < MANAGER_IDLE => {
                *last = Instant::now();
                Ok(m.clone())
            }
            _ => {
                *g = None;
                Err("Cần mở khóa quyền quản lý (nhập mã PIN).".into())
            }
        }
    }
}

// ------------------------------------------------------------------ hệ thống

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    db_path: String,
    backup_dir: String,
    schema_version: i64,
    has_manager: bool,
    branch_name: String,
    startup_warnings: Vec<String>,
    backup_keep: i64,
    backup_auto_daily: bool,
}

#[tauri::command]
fn app_info(app: tauri::AppHandle, st: State<AppState>) -> R<AppInfo> {
    let s = st.store()?;
    Ok(AppInfo {
        version: app.package_info().version.to_string(),
        db_path: s.db_path().to_string_lossy().into(),
        backup_dir: s.backup_dir().to_string_lossy().into(),
        schema_version: s.schema_version().map_err(err)?,
        has_manager: auth::has_any(&s).map_err(err)?,
        branch_name: settings::get_app(&s, "branch_name").map_err(err)?.unwrap_or_else(|| "iCool Dương Bá Trạc".into()),
        startup_warnings: st.startup_warnings.clone(),
        backup_keep: backup::keep_count(&s).map_err(err)?,
        backup_auto_daily: backup::auto_daily_enabled(&s).map_err(err)?,
    })
}

#[tauri::command]
fn set_branch_name(name: String, st: State<AppState>) -> R<()> {
    st.manager()?;
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err("Tên chi nhánh từ 1 đến 80 ký tự.".into());
    }
    settings::set_app(&*st.store()?, "branch_name", name).map_err(err)
}

// ------------------------------------------------------------------ quản lý

#[tauri::command]
fn manager_list(st: State<AppState>) -> R<Vec<auth::ManagerInfo>> {
    auth::list(&*st.store()?).map_err(err)
}

#[tauri::command]
fn manager_setup_first(name: String, pin: String, st: State<AppState>) -> R<Manager> {
    let m = auth::create_first(&*st.store()?, &name, &pin).map_err(err)?;
    *st.manager.lock().map_err(err)? = Some((m.clone(), Instant::now()));
    Ok(m)
}

#[tauri::command]
fn manager_unlock(manager_id: i64, pin: String, st: State<AppState>) -> R<Manager> {
    let m = auth::verify_pin(&*st.store()?, manager_id, &pin).map_err(err)?;
    *st.manager.lock().map_err(err)? = Some((m.clone(), Instant::now()));
    Ok(m)
}

#[tauri::command]
fn manager_lock(st: State<AppState>) -> R<()> {
    *st.manager.lock().map_err(err)? = None;
    Ok(())
}

#[tauri::command]
fn manager_session(st: State<AppState>) -> R<Option<Manager>> {
    Ok(st.manager().ok())
}

#[tauri::command]
fn manager_add(name: String, pin: String, st: State<AppState>) -> R<Manager> {
    let by = st.manager()?;
    auth::add(&*st.store()?, &by, &name, &pin).map_err(err)
}

#[tauri::command]
fn manager_change_pin(new_pin: String, st: State<AppState>) -> R<()> {
    let by = st.manager()?;
    auth::change_pin(&*st.store()?, &by, &new_pin).map_err(err)
}

#[tauri::command]
fn manager_set_active(id: i64, active: bool, st: State<AppState>) -> R<()> {
    let by = st.manager()?;
    auth::set_active(&*st.store()?, &by, id, active).map_err(err)
}

// ------------------------------------------------------------------ nhân viên & cài đặt

#[tauri::command]
fn employees_list(month: String, st: State<AppState>) -> R<Vec<employees::EmployeeWithTarget>> {
    employees::list_with_targets(&*st.store()?, &month).map_err(err)
}

#[tauri::command]
fn employee_add(input: employees::EmployeeInput, target: i64, month: String, st: State<AppState>) -> R<employees::Employee> {
    st.manager()?;
    employees::add(&mut *st.store()?, &input, target, &month).map_err(err)
}

#[tauri::command]
fn employee_update(id: i64, input: employees::EmployeeInput, st: State<AppState>) -> R<employees::Employee> {
    st.manager()?;
    employees::update(&*st.store()?, id, &input).map_err(err)
}

#[tauri::command]
fn employee_set_active(id: i64, active: bool, st: State<AppState>) -> R<employees::Employee> {
    st.manager()?;
    employees::set_active(&*st.store()?, id, active).map_err(err)
}

#[tauri::command]
fn employees_reorder(ids: Vec<i64>, st: State<AppState>) -> R<()> {
    st.manager()?;
    employees::reorder(&mut *st.store()?, &ids).map_err(err)
}

#[tauri::command]
fn settings_month(month: String, st: State<AppState>) -> R<settings::MonthSettings> {
    settings::branch_for_month(&*st.store()?, &month).map_err(err)
}

#[tauri::command]
fn settings_set_month(month: String, value: settings::BranchSettings, st: State<AppState>) -> R<settings::MonthSettings> {
    st.manager()?;
    let s = st.store()?;
    settings::set_branch_for_month(&s, &month, &value).map_err(err)?;
    settings::branch_for_month(&s, &month).map_err(err)
}

#[tauri::command]
fn targets_set_month(month: String, items: Vec<settings::TargetAssign>, st: State<AppState>) -> R<()> {
    st.manager()?;
    settings::set_targets_for_month(&mut *st.store()?, &month, &items).map_err(err)
}

// ------------------------------------------------------------------ ca & nhập liệu

#[tauri::command]
fn shifts_month(month: String, st: State<AppState>) -> R<Vec<shifts::Shift>> {
    shifts::list_month(&*st.store()?, &month).map_err(err)
}

#[tauri::command]
fn shift_events(date: String, st: State<AppState>) -> R<Vec<shifts::ShiftEvent>> {
    shifts::events(&*st.store()?, &date).map_err(err)
}

#[tauri::command]
fn shift_open(date: String, by: String, st: State<AppState>) -> R<shifts::Shift> {
    shifts::open(&mut *st.store()?, &date, &by).map_err(err)
}

#[tauri::command]
fn shift_close(date: String, by: String, st: State<AppState>) -> R<shifts::Shift> {
    shifts::close(&mut *st.store()?, &date, &by).map_err(err)
}

#[tauri::command]
fn shift_reopen(date: String, reason: String, st: State<AppState>) -> R<shifts::Shift> {
    let m = st.manager()?;
    shifts::reopen(&mut *st.store()?, &date, &m, &reason).map_err(err)
}

#[tauri::command]
fn day_sheet(date: String, st: State<AppState>) -> R<model::DaySheet> {
    model::day_sheet(&*st.store()?, &date).map_err(err)
}

#[tauri::command]
fn entry_save(
    date: String,
    employee_id: i64,
    values: entries::EntryValues,
    by: String,
    st: State<AppState>,
) -> R<Option<entries::StoredEntry>> {
    entries::save(&mut *st.store()?, &date, employee_id, &values, &by).map_err(err)
}

#[tauri::command]
fn counter_save(date: String, tt: Option<i64>, note: String, by: String, st: State<AppState>) -> R<Option<entries::CounterEntry>> {
    entries::save_counter(&mut *st.store()?, &date, tt, &note, &by).map_err(err)
}

// ------------------------------------------------------------------ số liệu tổng hợp

#[tauri::command]
fn month_model(month: String, st: State<AppState>) -> R<ttbill_core::calc::MonthModel> {
    model::month_model(&*st.store()?, &month).map_err(err)
}

#[tauri::command]
fn range_summary(from: String, to: String, st: State<AppState>) -> R<model::RangeSummary> {
    model::range_summary(&*st.store()?, &from, &to).map_err(err)
}

// ------------------------------------------------------------------ sao lưu, nhập, xuất

#[tauri::command]
fn backups_list(st: State<AppState>) -> R<Vec<backup::BackupRecord>> {
    backup::list(&*st.store()?).map_err(err)
}

#[tauri::command]
fn backup_create(dir: Option<String>, name: Option<String>, st: State<AppState>) -> R<backup::BackupRecord> {
    let dir = dir.map(PathBuf::from);
    backup::create(&*st.store()?, backup::Kind::Manual, dir.as_deref(), name.as_deref()).map_err(err)
}

#[tauri::command]
fn backup_inspect(path: String) -> backup::BackupInfo {
    backup::inspect(std::path::Path::new(&path))
}

#[tauri::command]
fn backup_restore(path: String, st: State<AppState>) -> R<backup::RestoreResult> {
    let m = st.manager()?;
    backup::restore(&mut *st.store()?, std::path::Path::new(&path), &m).map_err(err)
}

#[tauri::command]
fn backup_set_policy(auto_daily: bool, keep: i64, st: State<AppState>) -> R<usize> {
    st.manager()?;
    let s = st.store()?;
    backup::set_policy(&s, auto_daily, keep).map_err(err)?;
    backup::prune(&s).map_err(err)
}

#[tauri::command]
fn import_preview(path: String, st: State<AppState>) -> R<import::ImportReport> {
    let bytes = std::fs::read(&path).map_err(err)?;
    import::preview(&*st.store()?, &bytes).map_err(err)
}

#[tauri::command]
fn import_run(path: String, st: State<AppState>) -> R<import::ImportReport> {
    st.manager()?;
    let bytes = std::fs::read(&path).map_err(err)?;
    let name = std::path::Path::new(&path).file_name().map(|f| f.to_string_lossy().into_owned());
    import::import(&mut *st.store()?, &bytes, name.as_deref()).map_err(err)
}

#[tauri::command]
fn export_report(
    kinds: Vec<export::ReportKind>,
    from: String,
    to: String,
    employee_id: Option<i64>,
    path: String,
    st: State<AppState>,
) -> R<()> {
    export::export_report(&*st.store()?, &kinds, &from, &to, employee_id, std::path::Path::new(&path)).map_err(err)
}

#[tauri::command]
fn export_json(path: String, st: State<AppState>) -> R<()> {
    let v = export::export_json(&*st.store()?).map_err(err)?;
    std::fs::write(&path, serde_json::to_vec_pretty(&v).map_err(err)?).map_err(err)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let base = app.path().app_data_dir()?;
            let version = app.package_info().version.to_string();
            let store = match Store::open(base.join("data").join("ttbill.db"), base.join("backups"), &version) {
                Ok(s) => s,
                Err(e) => {
                    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
                    app.dialog()
                        .message(format!("Không mở được dữ liệu. Ứng dụng sẽ đóng để bảo vệ dữ liệu.\n\n{e}"))
                        .title("Theo dõi TT/Bill")
                        .kind(MessageDialogKind::Error)
                        .blocking_show();
                    return Err(e.into());
                }
            };
            let mut warnings = Vec::new();
            if let Err(e) = backup::auto_daily(&store) {
                warnings.push(format!("Sao lưu tự động hôm nay thất bại: {e}"));
            }
            app.manage(AppState { store: Mutex::new(store), manager: Mutex::new(None), startup_warnings: warnings });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            set_branch_name,
            manager_list,
            manager_setup_first,
            manager_unlock,
            manager_lock,
            manager_session,
            manager_add,
            manager_change_pin,
            manager_set_active,
            employees_list,
            employee_add,
            employee_update,
            employee_set_active,
            employees_reorder,
            settings_month,
            settings_set_month,
            targets_set_month,
            shifts_month,
            shift_events,
            shift_open,
            shift_close,
            shift_reopen,
            day_sheet,
            entry_save,
            counter_save,
            month_model,
            range_summary,
            backups_list,
            backup_create,
            backup_inspect,
            backup_restore,
            backup_set_policy,
            import_preview,
            import_run,
            export_report,
            export_json,
        ])
        .run(tauri::generate_context!())
        .expect("không khởi động được ứng dụng");
}
