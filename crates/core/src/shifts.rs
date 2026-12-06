//! Ca làm việc: mở ca, kết ca (khóa số liệu), mở lại ca (chỉ quản lý).

use crate::{auth::Manager, check_date, invalid, now, Error, Result, Store};
use rusqlite::{params, OptionalExtension, Row};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ShiftStatus {
    /// Chưa mở ca
    None,
    Open,
    Closed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shift {
    pub work_date: String,
    pub status: ShiftStatus,
    pub opened_at: Option<String>,
    pub opened_by: Option<String>,
    pub closed_at: Option<String>,
    pub closed_by: Option<String>,
    pub imported: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShiftEvent {
    pub action: String,
    pub at: String,
    pub by_name: Option<String>,
    pub reason: Option<String>,
}

const COLS: &str = "work_date, status, opened_at, opened_by, closed_at, closed_by, imported";

fn from_row(r: &Row) -> rusqlite::Result<Shift> {
    let status: String = r.get(1)?;
    Ok(Shift {
        work_date: r.get(0)?,
        status: if status == "open" { ShiftStatus::Open } else { ShiftStatus::Closed },
        opened_at: r.get(2)?,
        opened_by: r.get(3)?,
        closed_at: r.get(4)?,
        closed_by: r.get(5)?,
        imported: r.get::<_, i64>(6)? == 1,
    })
}

pub fn get(s: &Store, date: &str) -> Result<Shift> {
    check_date(date)?;
    let row = s
        .conn
        .query_row(&format!("SELECT {COLS} FROM shifts WHERE work_date = ?1"), [date], from_row)
        .optional()?;
    Ok(row.unwrap_or(Shift {
        work_date: date.into(),
        status: ShiftStatus::None,
        opened_at: None,
        opened_by: None,
        closed_at: None,
        closed_by: None,
        imported: false,
    }))
}

pub fn list_month(s: &Store, month: &str) -> Result<Vec<Shift>> {
    crate::check_month(month)?;
    let mut st = s.conn.prepare(&format!(
        "SELECT {COLS} FROM shifts WHERE substr(work_date, 1, 7) = ?1 ORDER BY work_date DESC"
    ))?;
    let rows = st.query_map([month], from_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub fn events(s: &Store, date: &str) -> Result<Vec<ShiftEvent>> {
    let mut st = s
        .conn
        .prepare("SELECT action, at, by_name, reason FROM shift_events WHERE work_date = ?1 ORDER BY id")?;
    let rows = st
        .query_map([date], |r| Ok(ShiftEvent { action: r.get(0)?, at: r.get(1)?, by_name: r.get(2)?, reason: r.get(3)? }))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

fn clean_who(by: &str) -> Result<String> {
    let by = by.trim();
    if by.is_empty() {
        return invalid("Chọn người mở ca.");
    }
    Ok(by.to_string())
}

pub fn open(s: &mut Store, date: &str, by: &str) -> Result<Shift> {
    check_date(date)?;
    let by = clean_who(by)?;
    if get(s, date)?.status != ShiftStatus::None {
        return invalid("Ngày này đã có ca.");
    }
    let at = now();
    let tx = s.conn.transaction()?;
    tx.execute(
        "INSERT INTO shifts(work_date, status, opened_at, opened_by) VALUES (?1, 'open', ?2, ?3)",
        params![date, at, by],
    )?;
    tx.execute(
        "INSERT INTO shift_events(work_date, action, at, by_name) VALUES (?1, 'open', ?2, ?3)",
        params![date, at, by],
    )?;
    tx.commit()?;
    get(s, date)
}

pub fn close(s: &mut Store, date: &str, by: &str) -> Result<Shift> {
    let by = clean_who(by)?;
    if get(s, date)?.status != ShiftStatus::Open {
        return invalid("Ca không ở trạng thái đang mở.");
    }
    let at = now();
    let tx = s.conn.transaction()?;
    tx.execute(
        "UPDATE shifts SET status = 'closed', closed_at = ?2, closed_by = ?3 WHERE work_date = ?1",
        params![date, at, by],
    )?;
    tx.execute(
        "INSERT INTO shift_events(work_date, action, at, by_name) VALUES (?1, 'close', ?2, ?3)",
        params![date, at, by],
    )?;
    tx.commit()?;
    get(s, date)
}

/// Mở lại ca đã kết. Cần quyền quản lý.
pub fn reopen(s: &mut Store, date: &str, manager: &Manager, reason: &str) -> Result<Shift> {
    if get(s, date)?.status != ShiftStatus::Closed {
        return invalid("Chỉ mở lại được ca đã kết.");
    }
    let at = now();
    let tx = s.conn.transaction()?;
    tx.execute(
        "UPDATE shifts SET status = 'open', closed_at = NULL, closed_by = NULL WHERE work_date = ?1",
        params![date],
    )?;
    tx.execute(
        "INSERT INTO shift_events(work_date, action, at, by_name, reason) VALUES (?1, 'reopen', ?2, ?3, ?4)",
        params![date, at, manager.name, reason.trim()],
    )?;
    tx.commit()?;
    get(s, date)
}

/// Lỗi chuẩn khi ghi vào ca không mở.
pub(crate) fn require_open(s: &Store, date: &str) -> Result<()> {
    match get(s, date)?.status {
        ShiftStatus::Open => Ok(()),
        ShiftStatus::None => Err(Error::Invalid("Chưa mở ca cho ngày này.".into())),
        ShiftStatus::Closed => Err(Error::Invalid("Ca đã kết, số liệu đã khóa. Quản lý cần mở lại ca để sửa.".into())),
    }
}
