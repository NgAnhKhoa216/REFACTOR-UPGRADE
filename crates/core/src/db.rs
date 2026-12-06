//! Mở database, chạy migration có sao lưu trước.

use crate::{backup, Error, Result};
use rusqlite::Connection;
use std::path::{Path, PathBuf};

/// Migration theo thứ tự; phần tử thứ i đưa `user_version` từ i lên i+1.
/// Chỉ được THÊM file mới, không sửa file đã phát hành.
pub const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/0001_init.sql"),
    include_str!("../migrations/0002_counter_reviews_penalty_mode.sql"),
];

pub fn latest_version() -> i64 {
    MIGRATIONS.len() as i64
}

pub struct Store {
    pub(crate) conn: Connection,
    pub(crate) db_path: PathBuf,
    pub(crate) backup_dir: PathBuf,
}

fn connect(path: &Path) -> Result<Connection> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "FULL")?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(conn)
}

pub(crate) fn user_version(conn: &Connection) -> Result<i64> {
    Ok(conn.pragma_query_value(None, "user_version", |r| r.get(0))?)
}

impl Store {
    /// Mở (hoặc tạo) database. Nếu có migration cần chạy trên database đã có dữ liệu,
    /// sao lưu `pre_migration` trước; nếu phiên bản app khác lần chạy trước, sao lưu `pre_update`.
    pub fn open(db_path: impl Into<PathBuf>, backup_dir: impl Into<PathBuf>, app_version: &str) -> Result<Store> {
        let db_path = db_path.into();
        let backup_dir = backup_dir.into();
        if let Some(dir) = db_path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::create_dir_all(&backup_dir)?;
        let conn = connect(&db_path)?;
        let mut store = Store { conn, db_path, backup_dir };
        store.migrate()?;
        store.note_app_version(app_version)?;
        Ok(store)
    }

    /// Database trong bộ nhớ, dùng cho test.
    pub fn open_in_memory(backup_dir: impl Into<PathBuf>) -> Result<Store> {
        let conn = Connection::open_in_memory()?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        let mut store = Store { conn, db_path: PathBuf::from(":memory:"), backup_dir: backup_dir.into() };
        store.migrate()?;
        Ok(store)
    }

    pub fn db_path(&self) -> &Path {
        &self.db_path
    }

    pub fn backup_dir(&self) -> &Path {
        &self.backup_dir
    }

    pub fn schema_version(&self) -> Result<i64> {
        user_version(&self.conn)
    }

    fn migrate(&mut self) -> Result<()> {
        let current = user_version(&self.conn)?;
        let latest = latest_version();
        if current > latest {
            return Err(Error::Invalid(format!(
                "Database thuộc phiên bản mới hơn ({current} > {latest}). Hãy cài phiên bản phần mềm mới hơn."
            )));
        }
        if current == latest {
            return Ok(());
        }
        if current > 0 {
            // Bắt buộc: không chạy migration nếu chưa sao lưu được.
            backup::create(self, backup::Kind::PreMigration, None, None)?;
        }
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(current as usize) {
            let tx = self.conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", (i + 1) as i64)?;
            tx.commit()?;
        }
        Ok(())
    }

    fn note_app_version(&mut self, app_version: &str) -> Result<()> {
        let prev = crate::settings::get_app(self, "app_version")?;
        if let Some(prev) = prev.as_deref() {
            if prev != app_version {
                backup::create(self, backup::Kind::PreUpdate, None, None)?;
            }
        }
        crate::settings::set_app(self, "app_version", app_version)
    }

    /// Đóng kết nối hiện tại và mở lại (dùng sau khi phục hồi file).
    pub(crate) fn reconnect(&mut self) -> Result<()> {
        let fresh = connect(&self.db_path)?;
        let old = std::mem::replace(&mut self.conn, fresh);
        drop(old);
        self.migrate()
    }

    pub(crate) fn release_connection(&mut self) -> Result<()> {
        // Thay bằng kết nối tạm trong bộ nhớ để Windows nhả khóa file.
        let tmp = Connection::open_in_memory()?;
        let old = std::mem::replace(&mut self.conn, tmp);
        old.close().map_err(|(_, e)| Error::Db(e))
    }
}
