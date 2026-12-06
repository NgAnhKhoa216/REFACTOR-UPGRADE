//! Xuất báo cáo (Excel, CSV) và xuất toàn bộ dữ liệu (JSON).
//! Số liệu lấy từ `model`, tức cùng công thức với màn hình.

use crate::calc::Status;
use crate::model::{self, RangeSummary};
use crate::{employees, entries, invalid, Result, Store};
use rust_xlsxwriter::{Format, Workbook};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;

#[derive(Debug, Clone)]
pub enum Cell {
    Text(String),
    Int(i64),
    Pct(Option<i64>),
}

pub struct Table {
    pub title: String,
    pub headers: Vec<&'static str>,
    pub rows: Vec<Vec<Cell>>,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReportKind {
    Daily,
    Employees,
    Detail,
    Reviews,
}

fn status_vi(s: Status) -> &'static str {
    match s {
        Status::None => "Chưa có bill",
        Status::Ok => "Đạt",
        Status::Warn => "Chưa đạt (thiếu ≤ 10 điểm)",
        Status::Bad => "Chưa đạt (thiếu > 10 điểm)",
    }
}

fn t(s: impl Into<String>) -> Cell {
    Cell::Text(s.into())
}

pub fn build(s: &Store, kind: ReportKind, from: &str, to: &str, employee_id: Option<i64>) -> Result<Table> {
    let r: RangeSummary = model::range_summary(s, from, to)?;
    let period = format!("{from} đến {to}");
    Ok(match kind {
        ReportKind::Daily => Table {
            title: format!("Tổng hợp theo ngày, {period}"),
            headers: vec![
                "Ngày", "Số bill", "Bill BH không TT", "TT nhân viên", "TT quầy bù", "Tổng TT", "Tỷ lệ TT", "Target chi nhánh",
                "ĐG App CRM", "ĐG Zalo", "ĐG QR", "ĐG chưa phân loại", "Tổng ĐG", "Tỷ lệ ĐG",
            ],
            rows: r
                .days
                .iter()
                .map(|d| {
                    vec![
                        t(&d.date), Cell::Int(d.tot_bill), Cell::Int(d.tot_nb), Cell::Int(d.emp_tt), Cell::Int(d.qb),
                        Cell::Int(d.tot_tt), Cell::Pct(d.tot_pct), Cell::Pct(Some(d.branch_target)),
                        Cell::Int(d.reviews.crm), Cell::Int(d.reviews.zalo), Cell::Int(d.reviews.qr),
                        Cell::Int(d.reviews.legacy), Cell::Int(d.tot_review), Cell::Pct(d.review_pct),
                    ]
                })
                .chain(std::iter::once(vec![
                    t("TỔNG"), Cell::Int(r.tot_bill), Cell::Int(r.tot_nb), Cell::Int(r.emp_tt), Cell::Int(r.qb),
                    Cell::Int(r.tot_tt), Cell::Pct(r.tot_pct), Cell::Pct(Some(r.branch_target)),
                    Cell::Int(r.reviews.crm), Cell::Int(r.reviews.zalo), Cell::Int(r.reviews.qr),
                    Cell::Int(r.reviews.legacy), Cell::Int(r.tot_review), Cell::Pct(r.review_pct),
                ]))
                .collect(),
        },
        ReportKind::Employees | ReportKind::Reviews => {
            let emps = r.emps.iter().filter(|e| employee_id.is_none_or(|id| id == e.id));
            if kind == ReportKind::Employees {
                Table {
                    title: format!("Kết quả nhân viên, {period}"),
                    headers: vec![
                        "Nhân viên", "Target TT", "Số bill", "Bill BH không TT", "TT", "Tỷ lệ TT", "Trạng thái", "Cần thêm TT",
                        "Tiền phạt tạm tính (đ)",
                    ],
                    rows: emps
                        .map(|e| {
                            vec![
                                t(&e.name), Cell::Pct(Some(e.target)), Cell::Int(e.bill), Cell::Int(e.nb), Cell::Int(e.tt),
                                Cell::Pct(e.pct), t(status_vi(e.status)), Cell::Int(e.need), Cell::Int(e.penalty),
                            ]
                        })
                        .collect(),
                }
            } else {
                Table {
                    title: format!("Đánh giá theo nguồn, {period}"),
                    headers: vec!["Nhân viên", "App CRM", "Zalo", "QR", "Chưa phân loại (dữ liệu cũ)", "Tổng ĐG", "Tỷ lệ ĐG"],
                    rows: emps
                        .map(|e| {
                            vec![
                                t(&e.name), Cell::Int(e.reviews.crm), Cell::Int(e.reviews.zalo), Cell::Int(e.reviews.qr),
                                Cell::Int(e.reviews.legacy), Cell::Int(e.review), Cell::Pct(e.review_pct),
                            ]
                        })
                        // Đánh giá tại quầy lễ tân không thuộc nhân viên nào: 1 dòng riêng khi xem toàn chi nhánh.
                        .chain((employee_id.is_none() && r.qb_reviews.total() > 0).then(|| {
                            let q = r.qb_reviews;
                            vec![
                                t("Quầy lễ tân"), Cell::Int(q.crm), Cell::Int(q.zalo), Cell::Int(q.qr), Cell::Int(0),
                                Cell::Int(q.total()), Cell::Pct(None),
                            ]
                        }))
                        .collect(),
                }
            }
        }
        ReportKind::Detail => {
            let names: std::collections::HashMap<i64, String> =
                employees::list(s)?.into_iter().map(|e| (e.id, e.name)).collect();
            Table {
                title: format!("Chi tiết số liệu nhập, {period}"),
                headers: vec![
                    "Ngày", "Nhân viên", "Số bill", "TT", "ĐG App CRM", "ĐG Zalo", "ĐG QR", "ĐG chưa phân loại",
                    "Bill BH không TT", "Lý do", "Người nhập", "Cập nhật lúc",
                ],
                rows: entries::list_range(s, from, to)?
                    .into_iter()
                    .filter(|e| employee_id.is_none_or(|id| id == e.employee_id))
                    .map(|e| {
                        let o = |v: Option<i64>| v.map(Cell::Int).unwrap_or(t(""));
                        vec![
                            t(&e.work_date),
                            t(names.get(&e.employee_id).cloned().unwrap_or_default()),
                            o(e.values.bill), o(e.values.tt), o(e.values.review_crm), o(e.values.review_zalo),
                            o(e.values.review_qr), o(e.review_legacy), o(e.values.nobill), t(e.values.reason),
                            t(e.updated_by.unwrap_or_default()), t(e.updated_at),
                        ]
                    })
                    .collect(),
            }
        }
    })
}

fn csv_cell(c: &Cell) -> String {
    let raw = match c {
        Cell::Text(s) => s.clone(),
        Cell::Int(n) => n.to_string(),
        Cell::Pct(p) => p.map(|p| format!("{p}%")).unwrap_or_default(),
    };
    if raw.contains([',', '"', '\n', '\r']) || raw.starts_with(['=', '+', '-', '@']) {
        // Chặn công thức khi mở bằng Excel và escape dấu nháy.
        let safe = if raw.starts_with(['=', '+', '-', '@']) && !raw.parse::<f64>().is_ok() { format!("'{raw}") } else { raw };
        format!("\"{}\"", safe.replace('"', "\"\""))
    } else {
        raw
    }
}

pub fn write_csv(table: &Table, path: &Path) -> Result<()> {
    let mut out = String::from("\u{feff}"); // BOM để Excel đọc đúng tiếng Việt
    out.push_str(&table.headers.iter().map(|h| csv_cell(&Cell::Text(h.to_string()))).collect::<Vec<_>>().join(","));
    out.push_str("\r\n");
    for r in &table.rows {
        out.push_str(&r.iter().map(csv_cell).collect::<Vec<_>>().join(","));
        out.push_str("\r\n");
    }
    std::fs::write(path, out)?;
    Ok(())
}

pub fn write_xlsx(tables: &[Table], path: &Path) -> Result<()> {
    let x = |e: rust_xlsxwriter::XlsxError| crate::Error::Invalid(format!("Lỗi ghi Excel: {e}"));
    let mut wb = Workbook::new();
    let bold = Format::new().set_bold();
    let pct = Format::new().set_num_format("0\"%\"");
    for (i, tb) in tables.iter().enumerate() {
        let ws = wb.add_worksheet();
        let sheet_name: String = tb.title.split(',').next().unwrap_or("Báo cáo").chars().take(28).collect();
        ws.set_name(format!("{}. {}", i + 1, sheet_name).chars().take(31).collect::<String>()).map_err(x)?;
        ws.write_string_with_format(0, 0, &tb.title, &bold).map_err(x)?;
        for (c, h) in tb.headers.iter().enumerate() {
            ws.write_string_with_format(2, c as u16, *h, &bold).map_err(x)?;
            ws.set_column_width(c as u16, (h.chars().count().max(10) + 2) as f64).map_err(x)?;
        }
        for (r, row) in tb.rows.iter().enumerate() {
            let rr = (r + 3) as u32;
            for (c, cell) in row.iter().enumerate() {
                let cc = c as u16;
                match cell {
                    Cell::Text(s) => ws.write_string(rr, cc, s).map(|_| ()),
                    Cell::Int(n) => ws.write_number(rr, cc, *n as f64).map(|_| ()),
                    Cell::Pct(Some(p)) => ws.write_number_with_format(rr, cc, *p as f64, &pct).map(|_| ()),
                    Cell::Pct(None) => ws.write_string(rr, cc, "–").map(|_| ()),
                }
                .map_err(x)?;
            }
        }
        ws.set_freeze_panes(3, 1).map_err(x)?;
    }
    wb.save(path).map_err(x)?;
    Ok(())
}

/// Xuất báo cáo ra file; định dạng theo đuôi file (.xlsx hoặc .csv).
pub fn export_report(s: &Store, kinds: &[ReportKind], from: &str, to: &str, employee_id: Option<i64>, path: &Path) -> Result<()> {
    if kinds.is_empty() {
        return invalid("Chọn ít nhất một loại báo cáo.");
    }
    let tables = kinds.iter().map(|k| build(s, *k, from, to, employee_id)).collect::<Result<Vec<_>>>()?;
    match path.extension().and_then(|e| e.to_str()).map(str::to_lowercase).as_deref() {
        Some("xlsx") => write_xlsx(&tables, path),
        Some("csv") => {
            if tables.len() > 1 {
                return invalid("File CSV chỉ chứa được một loại báo cáo.");
            }
            write_csv(&tables[0], path)
        }
        _ => invalid("Chỉ hỗ trợ file .xlsx hoặc .csv."),
    }
}

/// Toàn bộ dữ liệu dạng JSON, phục vụ di chuyển và kiểm tra.
pub fn export_json(s: &Store) -> Result<Value> {
    let mut tables = serde_json::Map::new();
    for name in [
        "app_settings", "employees", "employee_targets", "branch_settings", "shifts", "shift_events",
        "daily_entries", "counter_entries", "backups", "import_runs",
    ] {
        let mut st = s.conn.prepare(&format!("SELECT * FROM {name}"))?;
        let cols: Vec<String> = st.column_names().iter().map(|c| c.to_string()).collect();
        let rows = st
            .query_map([], |r| {
                let mut o = serde_json::Map::new();
                for (i, c) in cols.iter().enumerate() {
                    let v = match r.get_ref(i)? {
                        rusqlite::types::ValueRef::Null => Value::Null,
                        rusqlite::types::ValueRef::Integer(n) => json!(n),
                        rusqlite::types::ValueRef::Real(f) => json!(f),
                        rusqlite::types::ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
                        rusqlite::types::ValueRef::Blob(_) => Value::Null,
                    };
                    o.insert(c.clone(), v);
                }
                Ok(Value::Object(o))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        tables.insert(name.into(), Value::Array(rows));
    }
    // Không xuất mã PIN đã băm.
    Ok(json!({
        "format": "ttbill-desktop-export",
        "schemaVersion": s.schema_version()?,
        "exportedAt": crate::now(),
        "tables": tables,
    }))
}
