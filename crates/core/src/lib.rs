//! Lõi nghiệp vụ của Theo dõi TT/Bill: công thức, lưu trữ SQLite,
//! sao lưu/phục hồi, nhập dữ liệu bản HTML và xuất báo cáo.
//!
//! Lớp này không phụ thuộc Tauri nên chạy test được trên mọi máy.

pub mod auth;
pub mod backup;
pub mod calc;
pub mod db;
pub mod employees;
pub mod entries;
pub mod export;
pub mod import;
pub mod model;
pub mod settings;
pub mod shifts;

pub use db::Store;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Lỗi cơ sở dữ liệu: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("Lỗi đọc/ghi file: {0}")]
    Io(#[from] std::io::Error),
    #[error("Dữ liệu JSON không hợp lệ: {0}")]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    Forbidden(String),
    #[error("{0}")]
    NotFound(String),
}

pub type Result<T> = std::result::Result<T, Error>;

pub(crate) fn invalid<T>(msg: impl Into<String>) -> Result<T> {
    Err(Error::Invalid(msg.into()))
}

pub(crate) fn now() -> String {
    chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

pub(crate) fn check_date(d: &str) -> Result<()> {
    if chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok() && d.len() == 10 {
        Ok(())
    } else {
        invalid(format!("Ngày không hợp lệ: {d}"))
    }
}

pub(crate) fn check_month(m: &str) -> Result<()> {
    check_date(&format!("{m}-01")).map_err(|_| Error::Invalid(format!("Tháng không hợp lệ: {m}")))
}
