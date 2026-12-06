//! Quyền quản lý bằng mã PIN (băm Argon2, không lưu PIN gốc).
//!
//! Các thao tác cần quyền quản lý nhận tham số `&Manager`; giá trị này chỉ tạo được
//! qua `verify_pin` hoặc khi tạo tài khoản quản lý đầu tiên.

use crate::{invalid, now, Error, Result, Store};
use argon2::password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use rusqlite::params;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Manager {
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagerInfo {
    pub id: i64,
    pub name: String,
    pub active: bool,
}

fn check_pin(pin: &str) -> Result<()> {
    if !(4..=12).contains(&pin.len()) || !pin.chars().all(|c| c.is_ascii_digit()) {
        return invalid("Mã PIN gồm 4 đến 12 chữ số.");
    }
    Ok(())
}

fn hash(pin: &str) -> Result<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(pin.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| Error::Invalid(format!("Không tạo được mã PIN: {e}")))
}

pub fn list(s: &Store) -> Result<Vec<ManagerInfo>> {
    let mut st = s.conn.prepare("SELECT id, display_name, active FROM managers ORDER BY id")?;
    let rows = st
        .query_map([], |r| Ok(ManagerInfo { id: r.get(0)?, name: r.get(1)?, active: r.get::<_, i64>(2)? == 1 }))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub fn has_any(s: &Store) -> Result<bool> {
    Ok(s.conn.query_row("SELECT COUNT(*) FROM managers WHERE active = 1", [], |r| r.get::<_, i64>(0))? > 0)
}

fn insert(s: &Store, name: &str, pin: &str) -> Result<Manager> {
    let name = name.trim();
    if name.is_empty() {
        return invalid("Nhập tên quản lý.");
    }
    check_pin(pin)?;
    s.conn.execute(
        "INSERT INTO managers(display_name, pin_hash, active, created_at) VALUES (?1, ?2, 1, ?3)",
        params![name, hash(pin)?, now()],
    )?;
    Ok(Manager { id: s.conn.last_insert_rowid(), name: name.into() })
}

/// Tạo quản lý đầu tiên khi cài mới. Bị từ chối nếu đã có quản lý.
pub fn create_first(s: &Store, name: &str, pin: &str) -> Result<Manager> {
    if has_any(s)? {
        return Err(Error::Forbidden("Đã có tài khoản quản lý.".into()));
    }
    insert(s, name, pin)
}

pub fn add(s: &Store, _by: &Manager, name: &str, pin: &str) -> Result<Manager> {
    insert(s, name, pin)
}

pub fn verify_pin(s: &Store, manager_id: i64, pin: &str) -> Result<Manager> {
    let row: Option<(String, String)> = s
        .conn
        .query_row(
            "SELECT display_name, pin_hash FROM managers WHERE id = ?1 AND active = 1",
            [manager_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .ok();
    let Some((name, stored)) = row else {
        return Err(Error::Forbidden("Không tìm thấy tài khoản quản lý.".into()));
    };
    let parsed = PasswordHash::new(&stored).map_err(|_| Error::Forbidden("Mã PIN lưu trữ bị hỏng.".into()))?;
    Argon2::default()
        .verify_password(pin.as_bytes(), &parsed)
        .map_err(|_| Error::Forbidden("Sai mã PIN.".into()))?;
    Ok(Manager { id: manager_id, name })
}

pub fn change_pin(s: &Store, manager: &Manager, new_pin: &str) -> Result<()> {
    check_pin(new_pin)?;
    s.conn.execute("UPDATE managers SET pin_hash = ?1 WHERE id = ?2", params![hash(new_pin)?, manager.id])?;
    Ok(())
}

pub fn set_active(s: &Store, by: &Manager, id: i64, active: bool) -> Result<()> {
    if !active && by.id == id {
        return invalid("Không thể tự khóa tài khoản đang dùng.");
    }
    if !active {
        let others: i64 = s.conn.query_row(
            "SELECT COUNT(*) FROM managers WHERE active = 1 AND id != ?1",
            [id],
            |r| r.get(0),
        )?;
        if others == 0 {
            return invalid("Phải còn ít nhất một quản lý.");
        }
    }
    s.conn.execute("UPDATE managers SET active = ?1 WHERE id = ?2", params![active as i64, id])?;
    Ok(())
}
