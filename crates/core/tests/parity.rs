//! Đối chiếu engine Rust với hàm `Calc.compute` GỐC của bản HTML.
//!
//! Test chạy `node legacy/gen-parity.cjs` (code JS gốc, không sửa) để sinh 305 bộ dữ liệu
//! (dữ liệu mẫu tháng 11/2026, các ca biên và dữ liệu ngẫu nhiên), rồi so từng con số.

use serde_json::Value;
use std::collections::HashMap;
use ttbill_core::calc::{self, EmpConfig, EntryInput, MonthConfig};

fn opt(v: &Value) -> Option<i64> {
    v.as_f64().map(|f| f as i64)
}

fn num(v: &Value) -> Value {
    // JSON của JS: số nguyên có thể là float (vd 0 * 50000). Chuẩn hóa về i64.
    match v.as_f64() {
        Some(f) => Value::from(f as i64),
        None => v.clone(),
    }
}

fn eq(case: &str, what: &str, js: &Value, rs: Value) {
    assert_eq!(num(js), rs, "[{case}] {what}");
}

fn o(v: Option<i64>) -> Value {
    v.map(Value::from).unwrap_or(Value::Null)
}

#[test]
fn rust_engine_matches_legacy_html_calc() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let out = std::process::Command::new("node")
        .arg("legacy/gen-parity.cjs")
        .current_dir(&root)
        .output()
        .expect("cần Node.js để chạy code gốc của bản HTML");
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    let cases: Vec<Value> = serde_json::from_slice(&out.stdout).unwrap();
    assert!(cases.len() > 300);

    for c in &cases {
        let name = c["name"].as_str().unwrap();
        let cfg_js = &c["cfg"];
        let mut idx: HashMap<String, i64> = HashMap::new();
        let employees: Vec<EmpConfig> = cfg_js["employees"]
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
            .map(|(i, e)| {
                idx.insert(e["id"].as_str().unwrap().into(), i as i64 + 1);
                EmpConfig {
                    id: i as i64 + 1,
                    name: e["name"].as_str().unwrap().into(),
                    target: opt(&e["target"]).unwrap_or(95),
                    active: e["active"].as_bool() != Some(false),
                }
            })
            .collect();
        let cfg = MonthConfig {
            branch_target: opt(&cfg_js["branchTarget"]).unwrap_or(85),
            review_target: opt(&cfg_js["dgTarget"]).unwrap_or(30),
            penalty_rate: opt(&cfg_js["penaltyRate"]).unwrap_or(50000),
            penalty_mode: calc::PenaltyMode::Pct,
            exclude_nobill: cfg_js["excludeBH"].as_bool().unwrap_or(false),
            employees,
        };
        let mut entries = Vec::new();
        let mut counter = HashMap::new();
        for e in c["entries"].as_array().unwrap() {
            let date = e["date"].as_str().unwrap().to_string();
            let emp = e["emp"].as_str().unwrap();
            if emp == "qb" {
                counter.insert(date, calc::CounterInput { tt: opt(&e["tt"]), ..Default::default() });
                continue;
            }
            // Như bản gốc: dòng của nhân viên không có trong danh sách vẫn làm ngày xuất hiện.
            let id = idx.get(emp).copied().unwrap_or(-1);
            entries.push(EntryInput {
                date,
                employee_id: id,
                bill: opt(&e["bill"]),
                tt: opt(&e["tt"]),
                review_legacy: opt(&e["dg"]),
                nobill: opt(&e["nobill"]),
                reason: e["reason"].as_str().unwrap_or("").into(),
                ..Default::default()
            });
        }
        let month = c["month"].as_str().unwrap();
        let shift_dates: Vec<String> = c["shifts"]
            .as_object()
            .unwrap()
            .iter()
            .filter(|(_, s)| s["month"].as_str() == Some(month))
            .map(|(d, _)| d.clone())
            .collect();
        let m = calc::compute(&cfg, &entries, &counter, month, &shift_dates);
        let x = &c["expected"];
        let lid = |id: i64| idx.iter().find(|(_, v)| **v == id).unwrap().0.clone();

        let js_dates: Vec<String> = serde_json::from_value(x["dates"].clone()).unwrap();
        assert_eq!(js_dates, m.dates, "[{name}] dates");
        let js_emps: Vec<String> = x["emps"].as_array().unwrap().iter().map(|e| e["id"].as_str().unwrap().into()).collect();
        assert_eq!(js_emps, m.emps.iter().map(|e| lid(e.id)).collect::<Vec<_>>(), "[{name}] emps");

        for d in &m.dates {
            let jd = &x["days"][d];
            let rd = &m.days[d];
            for (k, v) in [
                ("qb", Value::from(rd.qb)), ("qbPct", o(rd.qb_pct)), ("totBill", rd.tot_bill.into()),
                ("totBase", rd.tot_base.into()), ("totNB", rd.tot_nb.into()), ("totTT", rd.tot_tt.into()),
                ("totDG", rd.tot_review.into()), ("totPct", o(rd.tot_pct)), ("dgPct", o(rd.review_pct)),
                ("short", o(rd.short)),
            ] {
                eq(name, &format!("{d}.{k}"), &jd[k], v);
            }
            for (id, r) in &rd.emp {
                let je = &jd["emp"][lid(*id)];
                for (k, v) in [
                    ("bill", Value::from(r.bill)), ("nb", r.nb.into()), ("base", r.base.into()), ("tt", r.tt.into()),
                    ("dg", r.review.into()), ("pct", o(r.pct)), ("dgPct", o(r.review_pct)), ("reason", r.reason.clone().into()),
                ] {
                    eq(name, &format!("{d}.{}.{k}", lid(*id)), &je[k], v);
                }
            }
        }
        let t = &m.total;
        for (k, v) in [
            ("qb", Value::from(t.qb)), ("totBill", t.tot_bill.into()), ("totBase", t.tot_base.into()),
            ("totNB", t.tot_nb.into()), ("totTT", t.tot_tt.into()), ("empTT", t.emp_tt.into()),
            ("totDG", t.tot_review.into()), ("totPct", o(t.tot_pct)), ("qbPct", o(t.qb_pct)),
            ("dgPct", o(t.review_pct)), ("short", o(t.short)), ("penalty", t.penalty.into()),
        ] {
            eq(name, &format!("total.{k}"), &x["total"][k], v);
        }
        for (id, r) in &t.emp {
            let je = &x["total"]["emp"][lid(*id)];
            for (k, v) in [
                ("bill", Value::from(r.bill)), ("nb", r.nb.into()), ("base", r.base.into()), ("tt", r.tt.into()),
                ("dg", r.review.into()), ("pct", o(r.pct)), ("dgPct", o(r.review_pct)), ("target", r.target.into()),
                ("status", serde_json::to_value(r.status).unwrap()), ("need", r.need.into()), ("penalty", r.penalty.into()),
            ] {
                eq(name, &format!("total.{}.{k}", lid(*id)), &je[k], v);
            }
        }
    }
}
