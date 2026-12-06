//! Sao lưu và phục hồi database.
//!
//! Bản sao lưu là file SQLite hoàn chỉnh tạo bằng `VACUUM INTO` (nhất quán kể cả khi đang mở).
//! Phục hồi chỉ ghi đè khi file được kiểm tra hợp lệ, và luôn sao lưu dữ liệu hiện tại trước.

use crate::auth::Manager;
use crate::db::{latest_version, user_version};
use crate::{invalid, now, settings, Error, Result, Store};
use rusqlite::{params, Connection, OpenFlags};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Manual,
    Daily,
    PreMigration,
    PreUpdate,
    PreRestore,
    PreImport,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Kind::Manual => "manual",
            Kind::Daily => "daily",
            Kind::PreMigration => "pre_migration",
            Kind::PreUpdate => "pre_update",
            Kind::PreRestore => "pre_restore",
            Kind::PreImport => "pre_import",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRecord {
    pub id: i64,
    pub created_at: String,
    pub file_path: String,
    pub file_name: String,
    pub size_bytes: Option<i64>,
    pub kind: String,
    pub status: String,
    pub error: Option<String>,
    pub schema_version: Option<i64>,
    /// File còn tồn tại trên đĩa
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub path: String,
    pub valid: bool,
    pub problem: Option<String>,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
    pub schema_version: i64,
    pub employees: i64,
    pub entries: i64,
    pub shifts: i64,
    pub first_date: Option<String>,
    pub last_date: Option<String>,
    pub last_backup_at: Option<String>,
}

pub const DEFAULT_KEEP: i64 = 30;

fn file_name_for(kind: Kind) -> String {
    format!("ttbill-{}-{}.db", kind.as_str().replace('_', "-"), chrono::Local::now().format("%Y%m%d-%H%M%S"))
}

fn record(s: &Store, kind: Kind, path: &Path, result: &std::result::Result<u64, String>) -> Result<i64> {
    let (size, status, err) = match result {
        Ok(n) => (Some(*n as i64), "ok", None),
        Err(e) => (None, "failed", Some(e.clone())),
    };
    s.conn.execute(
        "INSERT INTO backups(created_at, file_path, size_bytes, kind, status, error, schema_version)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![now(), path.to_string_lossy(), size, kind.as_str(), status, err, user_version(&s.conn).ok()],
    )?;
    Ok(s.conn.last_insert_rowid())
}

/// Tạo bản sao lưu. `dest_dir`/`name` để trống thì dùng thư mục sao lưu mặc định và tên tự sinh.
/// Không bao giờ ghi đè file đã có.
pub fn create(s: &Store, kind: Kind, dest_dir: Option<&Path>, name: Option<&str>) -> Result<BackupRecord> {
    let dir = dest_dir.map(Path::to_path_buf).unwrap_or_else(|| s.backup_dir.clone());
    std::fs::create_dir_all(&dir)?;
    let mut file = name.map(str::trim).filter(|n| !n.is_empty()).map(String::from).unwrap_or_else(|| file_name_for(kind));
    if file.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
        return invalid("Tên file không được chứa ký tự / \\ : * ? \" < > |");
    }
    if !(file.ends_with(".db") || file.ends_with(".sqlite")) {
        file.push_str(".db");
    }
    let mut path = dir.join(&file);
    if name.is_none() {
        // Tên tự sinh theo giây: thêm số thứ tự nếu tạo nhiều bản trong cùng một giây.
        let stem = file.trim_end_matches(".db").to_string();
        let mut k = 2;
        while path.exists() {
            path = dir.join(format!("{stem}-{k}.db"));
            k += 1;
        }
    }
    if path.exists() {
        return invalid(format!("File {} đã tồn tại. Chọn tên khác.", path.display()));
    }
    let result = s
        .conn
        .execute("VACUUM INTO ?1", [path.to_string_lossy()])
        .map_err(|e| e.to_string())
        .and_then(|_| std::fs::metadata(&path).map(|m| m.len()).map_err(|e| e.to_string()));
    let id = record(s, kind, &path, &result)?;
    if let Err(e) = result {
        return Err(Error::Invalid(format!("Sao lưu thất bại: {e}")));
    }
    get(s, id)
}

fn to_record(r: &rusqlite::Row) -> rusqlite::Result<BackupRecord> {
    let path: String = r.get(2)?;
    let p = PathBuf::from(&path);
    Ok(BackupRecord {
        id: r.get(0)?,
        created_at: r.get(1)?,
        file_name: p.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default(),
        exists: p.exists(),
        file_path: path,
        size_bytes: r.get(3)?,
        kind: r.get(4)?,
        status: r.get(5)?,
        error: r.get(6)?,
        schema_version: r.get(7)?,
    })
}

const COLS: &str = "id, created_at, file_path, size_bytes, kind, status, error, schema_version";

pub fn get(s: &Store, id: i64) -> Result<BackupRecord> {
    Ok(s.conn.query_row(&format!("SELECT {COLS} FROM backups WHERE id = ?1"), [id], to_record)?)
}

pub fn list(s: &Store) -> Result<Vec<BackupRecord>> {
    let mut st = s.conn.prepare(&format!("SELECT {COLS} FROM backups ORDER BY id DESC"))?;
    let rows = st.query_map([], to_record)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub fn keep_count(s: &Store) -> Result<i64> {
    Ok(settings::get_app(s, "backup_keep")?.and_then(|v| v.parse().ok()).unwrap_or(DEFAULT_KEEP))
}

pub fn auto_daily_enabled(s: &Store) -> Result<bool> {
    Ok(settings::get_app(s, "backup_auto_daily")?.as_deref() != Some("0"))
}

pub fn set_policy(s: &Store, auto_daily: bool, keep: i64) -> Result<()> {
    if !(1..=365).contains(&keep) {
        return invalid("Số bản sao lưu giữ lại phải từ 1 đến 365.");
    }
    settings::set_app(s, "backup_auto_daily", if auto_daily { "1" } else { "0" })?;
    settings::set_app(s, "backup_keep", &keep.to_string())
}

/// Sao lưu tự động mỗi ngày (gọi khi mở app). Trả về bản mới tạo nếu có.
pub fn auto_daily(s: &Store) -> Result<Option<BackupRecord>> {
    if !auto_daily_enabled(s)? {
        return Ok(None);
    }
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let done: i64 = s.conn.query_row(
        "SELECT COUNT(*) FROM backups WHERE kind = 'daily' AND status = 'ok' AND substr(created_at, 1, 10) = ?1",
        [&today],
        |r| r.get(0),
    )?;
    if done > 0 {
        return Ok(None);
    }
    let rec = create(s, Kind::Daily, None, None)?;
    prune(s)?;
    Ok(Some(rec))
}

/// Xóa bản sao lưu tự động quá số lượng cấu hình. Không bao giờ xóa bản sao lưu thủ công.
pub fn prune(s: &Store) -> Result<usize> {
    let keep = keep_count(s)?;
    let mut st = s.conn.prepare(
        "SELECT id, file_path FROM backups WHERE kind != 'manual' AND status = 'ok' ORDER BY id DESC LIMIT -1 OFFSET ?1",
    )?;
    let old: Vec<(i64, String)> = st.query_map([keep], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
    let mut removed = 0;
    for (id, path) in old {
        let p = Path::new(&path);
        // Chỉ xóa file nằm trong thư mục sao lưu của app.
        if p.starts_with(&s.backup_dir) && p.exists() {
            std::fs::remove_file(p)?;
        }
        s.conn.execute("DELETE FROM backups WHERE id = ?1", [id])?;
        removed += 1;
    }
    Ok(removed)
}

const REQUIRED_TABLES: &[&str] =
    &["employees", "employee_targets", "branch_settings", "shifts", "daily_entries", "counter_entries"];

/// Kiểm tra một file sao lưu mà không sửa gì.
pub fn inspect(path: &Path) -> BackupInfo {
    let meta = std::fs::metadata(path).ok();
    let mut info = BackupInfo {
        path: path.to_string_lossy().into_owned(),
        valid: false,
        problem: None,
        size_bytes: meta.as_ref().map(|m| m.len()).unwrap_or(0),
        modified_at: meta
            .and_then(|m| m.modified().ok())
            .map(|t| chrono::DateTime::<chrono::Local>::from(t).to_rfc3339_opts(chrono::SecondsFormat::Secs, false)),
        schema_version: 0,
        employees: 0,
        entries: 0,
        shifts: 0,
        first_date: None,
        last_date: None,
        last_backup_at: None,
    };
    if let Err(e) = inspect_into(path, &mut info) {
        info.problem = Some(e);
        info.valid = false;
    }
    info
}

fn inspect_into(path: &Path, info: &mut BackupInfo) -> std::result::Result<(), String> {
    if !path.is_file() {
        return Err("Không tìm thấy file.".into());
    }
    let mut head = [0u8; 16];
    use std::io::Read;
    std::fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut head))
        .map_err(|_| "File quá nhỏ hoặc không đọc được.".to_string())?;
    if &head != b"SQLite format 3\0" {
        return Err("Không phải file database SQLite.".into());
    }
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
        .map_err(|e| format!("Không mở được file: {e}"))?;
    let q = |sql: &str| -> std::result::Result<i64, String> { conn.query_row(sql, [], |r| r.get(0)).map_err(|e| e.to_string()) };
    let integrity: String =
        conn.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(|e| format!("Lỗi kiểm tra: {e}"))?;
    if integrity != "ok" {
        return Err(format!("File bị hỏng: {integrity}"));
    }
    info.schema_version = q("PRAGMA user_version")?;
    if info.schema_version < 1 {
        return Err("File không phải dữ liệu của Theo dõi TT/Bill.".into());
    }
    if info.schema_version > latest_version() {
        return Err("File thuộc phiên bản phần mềm mới hơn. Cập nhật phần mềm trước khi phục hồi.".into());
    }
    for t in REQUIRED_TABLES {
        let n = q(&format!("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = '{t}'"))?;
        if n == 0 {
            return Err(format!("Thiếu bảng {t}."));
        }
    }
    info.employees = q("SELECT COUNT(*) FROM employees")?;
    info.entries = q("SELECT COUNT(*) FROM daily_entries")?;
    info.shifts = q("SELECT COUNT(*) FROM shifts")?;
    let dates = conn
        .query_row("SELECT MIN(work_date), MAX(work_date) FROM daily_entries", [], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| e.to_string())?;
    info.first_date = dates.0;
    info.last_date = dates.1;
    info.last_backup_at = conn.query_row("SELECT MAX(created_at) FROM backups", [], |r| r.get(0)).unwrap_or(None);
    info.valid = true;
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub safety_backup: BackupRecord,
    pub restored: BackupInfo,
}

/// Phục hồi từ file sao lưu. Cần quyền quản lý.
pub fn restore(s: &mut Store, path: &Path, _manager: &Manager) -> Result<RestoreResult> {
    let info = inspect(path);
    if !info.valid {
        return invalid(format!("File sao lưu không hợp lệ: {}", info.problem.unwrap_or_default()));
    }
    if s.db_path.as_os_str() == ":memory:" {
        return invalid("Không phục hồi được vào database tạm.");
    }
    if path.canonicalize().ok() == s.db_path.canonicalize().ok() {
        return invalid("Không thể phục hồi từ chính database đang dùng.");
    }
    let safety = create(s, Kind::PreRestore, None, None)?;
    // Chép vào file tạm cạnh database rồi đổi tên: không bao giờ có database ghi dở.
    let tmp = s.db_path.with_extension("restore-tmp");
    std::fs::copy(path, &tmp)?;
    if !inspect(&tmp).valid {
        let _ = std::fs::remove_file(&tmp);
        return invalid("Bản chép tạm không hợp lệ, đã hủy phục hồi.");
    }
    s.release_connection()?;
    let swap = (|| -> std::io::Result<()> {
        for ext in ["db-wal", "db-shm"] {
            let p = s.db_path.with_extension(ext);
            if p.exists() {
                std::fs::remove_file(p)?;
            }
        }
        std::fs::rename(&tmp, &s.db_path)
    })();
    if let Err(e) = swap {
        let _ = std::fs::remove_file(&tmp);
        s.reconnect()?;
        return Err(Error::Io(e));
    }
    s.reconnect()?;
    // Ghi lại bản an toàn vào lịch sử của database vừa phục hồi để vẫn nhìn thấy nó.
    s.conn.execute(
        "INSERT INTO backups(created_at, file_path, size_bytes, kind, status, error, schema_version)
         VALUES (?1, ?2, ?3, 'pre_restore', 'ok', NULL, ?4)",
        params![safety.created_at, safety.file_path, safety.size_bytes, safety.schema_version],
    )?;
    let safety = get(s, s.conn.last_insert_rowid())?;
    Ok(RestoreResult { safety_backup: safety, restored: info })
}
