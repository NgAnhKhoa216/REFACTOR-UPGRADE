//! Nhập số liệu từng nhân viên theo ngày và TT quầy bù.

use crate::{check_date, employees, invalid, now, shifts, Result, Store};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

/// Giới hạn chặn lỗi gõ nhầm (vd thừa số 0).
pub const MAX_VALUE: i64 = 100_000;
pub const MAX_REASON: usize = 120;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntryValues {
    pub bill: Option<i64>,
    pub tt: Option<i64>,
    pub review_crm: Option<i64>,
    pub review_zalo: Option<i64>,
    pub review_qr: Option<i64>,
    pub nobill: Option<i64>,
    #[serde(default)]
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredEntry {
    pub work_date: String,
    pub employee_id: i64,
    #[serde(flatten)]
    pub values: EntryValues,
    /// `dg` của bản HTML (chưa phân loại nguồn); chỉ đọc
    pub review_legacy: Option<i64>,
    pub legacy_flags: String,
    pub updated_at: String,
    pub updated_by: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CounterEntry {
    pub work_date: String,
    pub tt: Option<i64>,
    pub review_crm: Option<i64>,
    pub review_zalo: Option<i64>,
    pub review_qr: Option<i64>,
    pub note: String,
    pub updated_at: String,
    pub updated_by: Option<String>,
}

fn check_num(v: Option<i64>, label: &str) -> Result<()> {
    match v {
        Some(x) if x < 0 => invalid(format!("{label} không được âm.")),
        Some(x) if x > MAX_VALUE => invalid(format!("{label} quá lớn ({x}). Kiểm tra lại số đã nhập.")),
        _ => Ok(()),
    }
}

pub fn validate(v: &EntryValues) -> Result<()> {
    check_num(v.bill, "Số bill")?;
    check_num(v.tt, "TT xin được")?;
    check_num(v.review_crm, "Đánh giá App CRM")?;
    check_num(v.review_zalo, "Đánh giá Zalo")?;
    check_num(v.review_qr, "Đánh giá QR")?;
    check_num(v.nobill, "Bill BH không TT")?;
    if let Some(nb) = v.nobill.filter(|&x| x > 0) {
        match v.bill {
            None => return invalid("Nhập Số bill trước khi nhập Bill BH không TT."),
            Some(b) if nb > b => {
                return invalid(format!("Bill BH không TT ({nb}) không được lớn hơn Số bill ({b})."))
            }
            _ => {}
        }
    }
    if v.reason.trim().chars().count() > MAX_REASON {
        return invalid(format!("Lý do tối đa {MAX_REASON} ký tự."));
    }
    Ok(())
}

/// Cảnh báo dữ liệu bất thường (không chặn lưu).
pub fn anomalies(v: &EntryValues) -> Vec<String> {
    let mut out = Vec::new();
    let bill = v.bill.unwrap_or(0);
    let tt = v.tt.unwrap_or(0);
    let reviews = v.review_crm.unwrap_or(0) + v.review_zalo.unwrap_or(0) + v.review_qr.unwrap_or(0);
    if bill == 0 && tt > 0 {
        out.push("Có TT nhưng Số bill bằng 0".into());
    }
    if bill > 0 && tt > bill * 3 {
        out.push(format!("TT ({tt}) gấp hơn 3 lần Số bill ({bill})"));
    }
    if reviews > 0 && reviews > bill {
        out.push(format!("Tổng đánh giá ({reviews}) lớn hơn Số bill ({bill})"));
    }
    if v.nobill.unwrap_or(0) > 0 && v.reason.trim().is_empty() {
        out.push("Có bill không lấy TT nhưng chưa ghi lý do".into());
    }
    out
}

fn is_empty(v: &EntryValues) -> bool {
    v.bill.is_none()
        && v.tt.is_none()
        && v.review_crm.is_none()
        && v.review_zalo.is_none()
        && v.review_qr.is_none()
        && v.nobill.is_none()
}

pub fn get(s: &Store, date: &str, employee_id: i64) -> Result<Option<StoredEntry>> {
    Ok(s.conn
        .query_row(
            "SELECT work_date, employee_id, bill, tt, review_crm, review_zalo, review_qr, nobill, nobill_reason,
                    review_legacy, legacy_flags, updated_at, updated_by
             FROM daily_entries WHERE work_date = ?1 AND employee_id = ?2",
            params![date, employee_id],
            row_to_entry,
        )
        .optional()?)
}

fn row_to_entry(r: &rusqlite::Row) -> rusqlite::Result<StoredEntry> {
    Ok(StoredEntry {
        work_date: r.get(0)?,
        employee_id: r.get(1)?,
        values: EntryValues {
            bill: r.get(2)?,
            tt: r.get(3)?,
            review_crm: r.get(4)?,
            review_zalo: r.get(5)?,
            review_qr: r.get(6)?,
            nobill: r.get(7)?,
            reason: r.get(8)?,
        },
        review_legacy: r.get(9)?,
        legacy_flags: r.get(10)?,
        updated_at: r.get(11)?,
        updated_by: r.get(12)?,
    })
}

pub fn list_range(s: &Store, from: &str, to: &str) -> Result<Vec<StoredEntry>> {
    let mut st = s.conn.prepare(
        "SELECT work_date, employee_id, bill, tt, review_crm, review_zalo, review_qr, nobill, nobill_reason,
                review_legacy, legacy_flags, updated_at, updated_by
         FROM daily_entries WHERE work_date BETWEEN ?1 AND ?2 ORDER BY work_date, employee_id",
    )?;
    let rows = st.query_map(params![from, to], row_to_entry)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Lưu số liệu của một nhân viên. Trả về dòng đọc lại từ database sau khi commit
/// (giao diện chỉ báo "đã lưu" khi nhận được kết quả này).
pub fn save(s: &mut Store, date: &str, employee_id: i64, v: &EntryValues, by: &str) -> Result<Option<StoredEntry>> {
    check_date(date)?;
    shifts::require_open(s, date)?;
    employees::get(s, employee_id)?;
    validate(v)?;
    // Như bản gốc: chỉ giữ lý do khi có bill không TT.
    let reason = if v.nobill.unwrap_or(0) > 0 { v.reason.trim().to_string() } else { String::new() };
    let tx = s.conn.transaction()?;
    let legacy: Option<i64> = tx
        .query_row(
            "SELECT review_legacy FROM daily_entries WHERE work_date = ?1 AND employee_id = ?2",
            params![date, employee_id],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    if is_empty(v) && legacy.is_none() {
        tx.execute("DELETE FROM daily_entries WHERE work_date = ?1 AND employee_id = ?2", params![date, employee_id])?;
    } else {
        tx.execute(
            "INSERT INTO daily_entries(work_date, employee_id, bill, tt, review_crm, review_zalo, review_qr, nobill,
                                       nobill_reason, updated_at, updated_by)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(work_date, employee_id) DO UPDATE SET
               bill = excluded.bill, tt = excluded.tt, review_crm = excluded.review_crm,
               review_zalo = excluded.review_zalo, review_qr = excluded.review_qr, nobill = excluded.nobill,
               nobill_reason = excluded.nobill_reason, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            params![
                date, employee_id, v.bill, v.tt, v.review_crm, v.review_zalo, v.review_qr, v.nobill, reason, now(), by
            ],
        )?;
    }
    tx.commit()?;
    get(s, date, employee_id)
}

const COUNTER_COLS: &str = "work_date, tt, review_crm, review_zalo, review_qr, note, updated_at, updated_by";

fn counter_row(r: &rusqlite::Row) -> rusqlite::Result<CounterEntry> {
    Ok(CounterEntry {
        work_date: r.get(0)?,
        tt: r.get(1)?,
        review_crm: r.get(2)?,
        review_zalo: r.get(3)?,
        review_qr: r.get(4)?,
        note: r.get(5)?,
        updated_at: r.get(6)?,
        updated_by: r.get(7)?,
    })
}

pub fn get_counter(s: &Store, date: &str) -> Result<Option<CounterEntry>> {
    Ok(s.conn
        .query_row(&format!("SELECT {COUNTER_COLS} FROM counter_entries WHERE work_date = ?1"), [date], counter_row)
        .optional()?)
}

pub fn list_counter_range(s: &Store, from: &str, to: &str) -> Result<Vec<CounterEntry>> {
    let mut st = s
        .conn
        .prepare(&format!("SELECT {COUNTER_COLS} FROM counter_entries WHERE work_date BETWEEN ?1 AND ?2 ORDER BY work_date"))?;
    let rows = st.query_map(params![from, to], counter_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Số liệu nhập ở thẻ quầy bù.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CounterValues {
    pub tt: Option<i64>,
    pub review_crm: Option<i64>,
    pub review_zalo: Option<i64>,
    pub review_qr: Option<i64>,
    #[serde(default)]
    pub note: String,
}

/// Lưu quầy bù (TT + đánh giá tại quầy). Mọi ô trống và không có ghi chú thì xóa dòng (như bản gốc).
pub fn save_counter(s: &mut Store, date: &str, v: &CounterValues, by: &str) -> Result<Option<CounterEntry>> {
    check_date(date)?;
    shifts::require_open(s, date)?;
    check_num(v.tt, "TT quầy bù")?;
    check_num(v.review_crm, "ĐG App CRM tại quầy")?;
    check_num(v.review_zalo, "ĐG Zalo tại quầy")?;
    check_num(v.review_qr, "ĐG QR tại quầy")?;
    let (tt, note) = (v.tt, v.note.trim());
    if note.chars().count() > 200 {
        return invalid("Ghi chú quầy bù tối đa 200 ký tự.");
    }
    if tt.is_none() && v.review_crm.is_none() && v.review_zalo.is_none() && v.review_qr.is_none() && note.is_empty() {
        s.conn.execute("DELETE FROM counter_entries WHERE work_date = ?1", [date])?;
    } else {
        s.conn.execute(
            "INSERT INTO counter_entries(work_date, tt, review_crm, review_zalo, review_qr, note, updated_at, updated_by)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(work_date) DO UPDATE SET tt = excluded.tt, review_crm = excluded.review_crm,
               review_zalo = excluded.review_zalo, review_qr = excluded.review_qr, note = excluded.note,
               updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            params![date, tt, v.review_crm, v.review_zalo, v.review_qr, note, now(), by],
        )?;
    }
    get_counter(s, date)
}
