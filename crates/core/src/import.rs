//! Nhập dữ liệu từ bản HTML cũ.
//!
//! Nhận một trong hai dạng JSON:
//! * File do nút "Xuất dữ liệu" của bản HTML tạo: `{ "format": "tt-bill-export", "docs": {...}, "computed": {...} }`
//! * Nội dung localStorage `tt-bill-local-v1`: object `{ "config/main": ..., "shifts/...": ..., "entries/...": ... }`
//!
//! Toàn bộ chạy trong 1 transaction. Nếu file có kết quả `computed` do code JS gốc tính,
//! từng tháng được tính lại bằng engine Rust và so sánh; lệch bất kỳ số nào thì rollback.

use crate::backup::{self, Kind};
use crate::calc::Status;
use crate::{invalid, model, now, Error, Result, Store};
use rusqlite::params;
use serde::Serialize;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub employees: usize,
    pub shifts: usize,
    pub entries: usize,
    pub counter_entries: usize,
    pub months: Vec<String>,
    pub verified_months: Vec<String>,
    pub warnings: Vec<String>,
    pub mismatches: Vec<String>,
    /// Dòng số liệu của nhân viên không có trong danh sách: bản HTML không tính chúng,
    /// nên không đưa vào bảng số liệu nhưng giữ nguyên văn ở đây.
    pub orphan_entries: Vec<Value>,
    pub committed: bool,
    pub safety_backup: Option<String>,
}

fn int_field(doc: &Value, key: &str, ctx: &str, warn: &mut Vec<String>) -> Option<i64> {
    match doc.get(key) {
        None | Some(Value::Null) => None,
        Some(Value::Number(n)) => {
            let f = n.as_f64().unwrap_or(0.0);
            if !f.is_finite() || f < 0.0 {
                warn.push(format!("{ctx}: {key} = {n} không hợp lệ, coi như trống (bản cũ tính là 0)."));
                None
            } else if f.fract() != 0.0 {
                warn.push(format!("{ctx}: {key} = {n} không phải số nguyên, làm tròn xuống."));
                Some(f.floor() as i64)
            } else {
                Some(f as i64)
            }
        }
        Some(other) => {
            warn.push(format!("{ctx}: {key} = {other} không phải số, coi như trống."));
            None
        }
    }
}

fn str_field(doc: &Value, key: &str) -> Option<String> {
    doc.get(key).and_then(Value::as_str).map(str::to_string)
}

fn valid_date(d: &str) -> bool {
    crate::check_date(d).is_ok()
}

/// Tách JSON đầu vào thành (docs, computed).
fn split_input(root: &Value) -> Result<(Map<String, Value>, Option<Map<String, Value>>)> {
    let obj = root.as_object().ok_or_else(|| Error::Invalid("File không phải JSON object.".into()))?;
    if obj.get("format").and_then(Value::as_str) == Some("tt-bill-export") {
        let docs = obj.get("docs").and_then(Value::as_object).cloned().ok_or_else(|| Error::Invalid("Thiếu 'docs'.".into()))?;
        let computed = obj.get("computed").and_then(Value::as_object).cloned();
        Ok((docs, computed))
    } else if obj.contains_key("config/main") {
        Ok((obj.clone(), None))
    } else {
        invalid("Không nhận ra định dạng. Cần file xuất từ bản HTML hoặc nội dung localStorage 'tt-bill-local-v1'.")
    }
}

fn db_is_empty(s: &Store) -> Result<bool> {
    let n: i64 = s.conn.query_row(
        "SELECT (SELECT COUNT(*) FROM employees) + (SELECT COUNT(*) FROM shifts) + (SELECT COUNT(*) FROM daily_entries)",
        [],
        |r| r.get(0),
    )?;
    Ok(n == 0)
}

/// Kiểm tra trước, không ghi gì.
pub fn preview(s: &Store, bytes: &[u8]) -> Result<ImportReport> {
    run(s, bytes, None, false)
}

/// Nhập thật. Tạo bản sao lưu `pre_import` trước.
pub fn import(s: &mut Store, bytes: &[u8], source_name: Option<&str>) -> Result<ImportReport> {
    let safety = backup::create(s, Kind::PreImport, None, None)?;
    let mut rep = run(s, bytes, source_name, true)?;
    rep.safety_backup = Some(safety.file_path);
    Ok(rep)
}

fn run(s: &Store, bytes: &[u8], source_name: Option<&str>, commit: bool) -> Result<ImportReport> {
    let sha = format!("{:x}", Sha256::digest(bytes));
    let seen: i64 = s.conn.query_row("SELECT COUNT(*) FROM import_runs WHERE source_sha256 = ?1", [&sha], |r| r.get(0))?;
    if seen > 0 {
        return invalid("File này đã được nhập trước đó.");
    }
    if !db_is_empty(s)? {
        return invalid("Chỉ nhập dữ liệu cũ vào database chưa có nhân viên, ca hay số liệu. Hãy sao lưu và dùng database mới.");
    }
    let root: Value = serde_json::from_slice(bytes)?;
    let (docs, computed) = split_input(&root)?;
    let mut rep = ImportReport::default();

    s.conn.execute_batch("BEGIN IMMEDIATE")?;
    let res = (|| -> Result<()> {
        write_all(s, &docs, &mut rep)?;
        if let Some(c) = &computed {
            verify(s, c, &mut rep)?;
        } else {
            rep.warnings.push("File không kèm kết quả tính của bản HTML nên không đối chiếu được từng tháng.".into());
        }
        Ok(())
    })();
    let ok = res.is_ok() && rep.mismatches.is_empty();
    if ok && commit {
        s.conn.execute(
            "INSERT INTO import_runs(at, source_name, source_sha256, report_json) VALUES (?1, ?2, ?3, ?4)",
            params![now(), source_name, sha, serde_json::to_string(&rep)?],
        )?;
        s.conn.execute_batch("COMMIT")?;
        rep.committed = true;
    } else {
        s.conn.execute_batch("ROLLBACK")?;
    }
    res?;
    Ok(rep)
}

fn write_all(s: &Store, docs: &Map<String, Value>, rep: &mut ImportReport) -> Result<()> {
    let cfg = docs.get("config/main").cloned().unwrap_or(Value::Null);
    let w = &mut rep.warnings;

    // Tháng sớm nhất có dữ liệu: cấu hình/target hiện tại áp từ tháng đó (bản HTML áp cho mọi tháng).
    let mut months: BTreeSet<String> = BTreeSet::new();
    for (path, doc) in docs {
        if path.starts_with("entries/") || path.starts_with("shifts/") {
            if let Some(d) = str_field(doc, "date").filter(|d| valid_date(d)) {
                months.insert(d[..7].to_string());
            }
        }
    }
    let first_month = months.iter().next().cloned().unwrap_or_else(|| chrono::Local::now().format("%Y-%m").to_string());
    rep.months = months.into_iter().collect();

    // Cài đặt chi nhánh, với mặc định giống `cfg()` của bản gốc.
    let num = |k: &str, d: i64| cfg.get(k).and_then(Value::as_f64).filter(|f| f.is_finite()).map(|f| f as i64).unwrap_or(d);
    s.conn.execute(
        "INSERT INTO branch_settings(month, branch_target, review_target, penalty_rate, exclude_nobill) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            first_month,
            num("branchTarget", crate::settings::DEFAULT_BRANCH_TARGET),
            num("dgTarget", crate::settings::DEFAULT_REVIEW_TARGET),
            num("penaltyRate", crate::settings::DEFAULT_PENALTY_RATE),
            cfg.get("excludeBH").and_then(Value::as_bool).unwrap_or(false) as i64
        ],
    )?;

    // Nhân viên
    let mut ids: HashMap<String, i64> = HashMap::new();
    let emps = cfg.get("employees").and_then(Value::as_array).cloned().unwrap_or_default();
    for (i, e) in emps.iter().enumerate() {
        let Some(lid) = str_field(e, "id").filter(|x| !x.is_empty()) else {
            w.push(format!("Bỏ qua nhân viên thứ {} vì không có id.", i + 1));
            continue;
        };
        let name = str_field(e, "name").map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).unwrap_or_else(|| lid.clone());
        let active = e.get("active").and_then(Value::as_bool) != Some(false);
        let target = e.get("target").and_then(Value::as_f64).filter(|f| f.is_finite()).map(|f| f as i64).unwrap_or(crate::settings::DEFAULT_EMP_TARGET);
        s.conn.execute(
            "INSERT INTO employees(legacy_id, name, active, sort_order, created_at, deactivated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![lid, name, active as i64, i as i64 + 1, now(), if active { None } else { Some(now()) }],
        )?;
        let id = s.conn.last_insert_rowid();
        s.conn.execute(
            "INSERT INTO employee_targets(employee_id, month, tt_target) VALUES (?1, ?2, ?3)",
            params![id, first_month, target.clamp(1, 200)],
        )?;
        if !(1..=200).contains(&target) {
            w.push(format!("{name}: target {target}% ngoài khoảng 1–200, đã giới hạn."));
        }
        ids.insert(lid, id);
        rep.employees += 1;
    }

    // Ca
    for (path, doc) in docs.iter().filter(|(p, _)| p.starts_with("shifts/")) {
        let date = str_field(doc, "date").unwrap_or_else(|| path["shifts/".len()..].to_string());
        if !valid_date(&date) {
            w.push(format!("{path}: ngày không hợp lệ, bỏ qua."));
            continue;
        }
        let status = if str_field(doc, "status").as_deref() == Some("open") { "open" } else { "closed" };
        s.conn.execute(
            "INSERT INTO shifts(work_date, status, opened_at, closed_at, imported, legacy_opened_by, legacy_closed_by)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                date,
                status,
                str_field(doc, "openedAt"),
                str_field(doc, "closedAt"),
                (doc.get("imported").and_then(Value::as_bool) == Some(true)) as i64,
                str_field(doc, "openedBy"),
                str_field(doc, "closedBy")
            ],
        )?;
        rep.shifts += 1;
    }

    // Số liệu
    for (path, doc) in docs.iter().filter(|(p, _)| p.starts_with("entries/")) {
        let (Some(date), Some(emp)) = (str_field(doc, "date"), str_field(doc, "emp")) else {
            w.push(format!("{path}: thiếu ngày hoặc nhân viên, bỏ qua."));
            continue;
        };
        if !valid_date(&date) {
            w.push(format!("{path}: ngày không hợp lệ, bỏ qua."));
            continue;
        }
        if let Some(m) = str_field(doc, "month") {
            if m != date[..7] {
                w.push(format!("{path}: trường month ({m}) khác tháng của ngày {date}."));
            }
        }
        let ctx = format!("{date} {emp}");
        if emp == "qb" {
            let tt = int_field(doc, "tt", &ctx, w);
            s.conn.execute(
                "INSERT INTO counter_entries(work_date, tt, note, updated_at, updated_by) VALUES (?1, ?2, '', ?3, 'Nhập từ bản HTML')",
                params![date, tt, now()],
            )?;
            rep.counter_entries += 1;
            continue;
        }
        let Some(&eid) = ids.get(&emp) else {
            w.push(format!("{path}: nhân viên '{emp}' không có trong danh sách. Bản HTML không tính dòng này; dữ liệu được giữ trong báo cáo nhập."));
            rep.orphan_entries.push(serde_json::json!({ "path": path, "doc": doc }));
            continue;
        };
        let bill = int_field(doc, "bill", &ctx, w);
        let nobill = int_field(doc, "nobill", &ctx, w);
        let mut flags = Vec::new();
        if nobill.unwrap_or(0) > bill.unwrap_or(0) {
            flags.push("nobill_gt_bill");
            w.push(format!("{ctx}: Bill BH không TT ({}) lớn hơn Số bill ({}). Giữ nguyên như bản cũ.", nobill.unwrap_or(0), bill.unwrap_or(0)));
        }
        let mut reason = str_field(doc, "reason").unwrap_or_default().trim().to_string();
        if reason.chars().count() > 120 {
            reason = reason.chars().take(120).collect();
            w.push(format!("{ctx}: lý do dài hơn 120 ký tự, đã cắt."));
        }
        s.conn.execute(
            "INSERT INTO daily_entries(work_date, employee_id, bill, tt, review_legacy, nobill, nobill_reason, legacy_flags, updated_at, updated_by)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'Nhập từ bản HTML')",
            params![
                date,
                eid,
                bill,
                int_field(doc, "tt", &ctx, w),
                int_field(doc, "dg", &ctx, w),
                nobill,
                reason,
                flags.join(","),
                now()
            ],
        )?;
        rep.entries += 1;
    }
    Ok(())
}

fn status_str(s: Status) -> &'static str {
    match s {
        Status::None => "none",
        Status::Ok => "ok",
        Status::Warn => "warn",
        Status::Bad => "bad",
    }
}

/// So kết quả Rust với kết quả `Calc.compute(...).total` do bản HTML tính.
fn verify(s: &Store, computed: &Map<String, Value>, rep: &mut ImportReport) -> Result<()> {
    let legacy_to_id: BTreeMap<String, i64> = s
        .conn
        .prepare("SELECT legacy_id, id FROM employees WHERE legacy_id IS NOT NULL")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    for (month, total) in computed {
        let m = model::month_model(s, month)?;
        let t = &m.total;
        let mut bad: Vec<String> = Vec::new();
        let mut diff = |what: String, js: &Value, rs: Value| {
            if js != &rs {
                bad.push(format!("{month} {what}: bản HTML = {js}, bản mới = {rs}"));
            }
        };
        let opt = |v: Option<i64>| v.map(Value::from).unwrap_or(Value::Null);
        diff("totBill".into(), &total["totBill"], t.tot_bill.into());
        diff("totTT".into(), &total["totTT"], t.tot_tt.into());
        diff("qb".into(), &total["qb"], t.qb.into());
        diff("totDG".into(), &total["totDG"], t.tot_review.into());
        diff("totPct".into(), &total["totPct"], opt(t.tot_pct));
        diff("dgPct".into(), &total["dgPct"], opt(t.review_pct));
        diff("penalty".into(), &total["penalty"], t.penalty.into());
        let js_emps = total.get("emp").and_then(Value::as_object).cloned().unwrap_or_default();
        if js_emps.len() != t.emp.len() {
            diff("số nhân viên".into(), &Value::from(js_emps.len()), Value::from(t.emp.len()));
        }
        for (lid, je) in &js_emps {
            let Some(r) = legacy_to_id.get(lid).and_then(|id| t.emp.get(id)) else {
                diff(lid.clone(), &Value::from("có"), Value::from("không có"));
                continue;
            };
            for (k, rv) in [
                ("bill", Value::from(r.bill)),
                ("tt", r.tt.into()),
                ("dg", r.review.into()),
                ("pct", opt(r.pct)),
                ("dgPct", opt(r.review_pct)),
                ("target", r.target.into()),
                ("status", status_str(r.status).into()),
                ("need", r.need.into()),
                ("penalty", r.penalty.into()),
            ] {
                diff(format!("{lid}.{k}"), &je[k], rv);
            }
        }
        rep.mismatches.extend(bad);
        rep.verified_months.push(month.clone());
    }
    Ok(())
}
