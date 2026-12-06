//! Quản lý nhân viên. Không bao giờ xóa: nhân viên nghỉ việc chỉ chuyển sang "ngừng hoạt động"
//! để giữ nguyên lịch sử số liệu.

use crate::{invalid, now, settings, Error, Result, Store};
use rusqlite::{params, Row};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Employee {
    pub id: i64,
    pub legacy_id: Option<String>,
    pub name: String,
    pub active: bool,
    pub sort_order: i64,
    pub note: String,
    pub created_at: String,
    pub deactivated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmployeeWithTarget {
    #[serde(flatten)]
    pub employee: Employee,
    pub target: i64,
    /// Target đã được giao riêng cho tháng đang xem
    pub target_explicit: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmployeeInput {
    pub name: String,
    #[serde(default)]
    pub note: String,
}

const COLS: &str = "id, legacy_id, name, active, sort_order, note, created_at, deactivated_at";

fn from_row(r: &Row) -> rusqlite::Result<Employee> {
    Ok(Employee {
        id: r.get(0)?,
        legacy_id: r.get(1)?,
        name: r.get(2)?,
        active: r.get::<_, i64>(3)? == 1,
        sort_order: r.get(4)?,
        note: r.get(5)?,
        created_at: r.get(6)?,
        deactivated_at: r.get(7)?,
    })
}

pub fn list(s: &Store) -> Result<Vec<Employee>> {
    let mut st = s.conn.prepare(&format!("SELECT {COLS} FROM employees ORDER BY sort_order, id"))?;
    let rows = st.query_map([], from_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub fn list_with_targets(s: &Store, month: &str) -> Result<Vec<EmployeeWithTarget>> {
    crate::check_month(month)?;
    list(s)?
        .into_iter()
        .map(|e| {
            let (target, target_explicit) = settings::emp_target(s, e.id, month)?;
            Ok(EmployeeWithTarget { employee: e, target, target_explicit })
        })
        .collect()
}

pub fn get(s: &Store, id: i64) -> Result<Employee> {
    s.conn
        .query_row(&format!("SELECT {COLS} FROM employees WHERE id = ?1"), [id], from_row)
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => Error::NotFound("Không tìm thấy nhân viên.".into()),
            e => e.into(),
        })
}

fn clean_name(name: &str) -> Result<String> {
    let n = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if n.is_empty() {
        return invalid("Tên nhân viên không được để trống.");
    }
    if n.chars().count() > 60 {
        return invalid("Tên nhân viên tối đa 60 ký tự.");
    }
    Ok(n)
}

fn ensure_unique(s: &Store, name: &str, except: Option<i64>) -> Result<()> {
    let dup: i64 = s.conn.query_row(
        "SELECT COUNT(*) FROM employees WHERE lower(name) = lower(?1) AND id IS NOT ?2",
        params![name, except],
        |r| r.get(0),
    )?;
    if dup > 0 {
        return invalid(format!("Đã có nhân viên tên \"{name}\"."));
    }
    Ok(())
}

/// Thêm nhân viên và giao Target TT từ `month`.
pub fn add(s: &mut Store, input: &EmployeeInput, target: i64, month: &str) -> Result<Employee> {
    let name = clean_name(&input.name)?;
    ensure_unique(s, &name, None)?;
    crate::check_month(month)?;
    if !(1..=200).contains(&target) {
        return invalid("Target TT cá nhân phải từ 1 đến 200%.");
    }
    let tx = s.conn.transaction()?;
    let order: i64 = tx.query_row("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM employees", [], |r| r.get(0))?;
    tx.execute(
        "INSERT INTO employees(name, active, sort_order, note, created_at) VALUES (?1, 1, ?2, ?3, ?4)",
        params![name, order, input.note.trim(), now()],
    )?;
    let id = tx.last_insert_rowid();
    tx.execute(
        "INSERT INTO employee_targets(employee_id, month, tt_target) VALUES (?1, ?2, ?3)",
        params![id, month, target],
    )?;
    tx.commit()?;
    get(s, id)
}

pub fn update(s: &Store, id: i64, input: &EmployeeInput) -> Result<Employee> {
    get(s, id)?;
    let name = clean_name(&input.name)?;
    ensure_unique(s, &name, Some(id))?;
    s.conn.execute(
        "UPDATE employees SET name = ?1, note = ?2 WHERE id = ?3",
        params![name, input.note.trim(), id],
    )?;
    get(s, id)
}

/// Ngừng hoạt động (nghỉ việc). Lịch sử giữ nguyên.
pub fn set_active(s: &Store, id: i64, active: bool) -> Result<Employee> {
    get(s, id)?;
    s.conn.execute(
        "UPDATE employees SET active = ?1, deactivated_at = CASE WHEN ?1 = 1 THEN NULL ELSE ?2 END WHERE id = ?3",
        params![active as i64, now(), id],
    )?;
    get(s, id)
}

pub fn reorder(s: &mut Store, ids: &[i64]) -> Result<()> {
    let tx = s.conn.transaction()?;
    for (i, id) in ids.iter().enumerate() {
        tx.execute("UPDATE employees SET sort_order = ?1 WHERE id = ?2", params![i as i64 + 1, id])?;
    }
    tx.commit()?;
    Ok(())
}
