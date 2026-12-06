//! Đọc dữ liệu từ database và tính chỉ số bằng `calc`. Mọi màn hình, báo cáo
//! và file xuất đều đi qua đây để dùng chung một công thức.

use crate::calc::{self, CounterInput, Day, EmpConfig, EntryInput, MonthConfig, MonthModel, PenaltyMode, Reviews, SourcePct, Status};
use crate::entries::{self, CounterEntry, EntryValues, StoredEntry};
use crate::settings::{self, BranchSettings};
use crate::shifts::{self, Shift};
use crate::{check_date, check_month, employees, invalid, Result, Store};
use chrono::{Datelike, NaiveDate};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

pub fn month_config(s: &Store, month: &str) -> Result<MonthConfig> {
    let b = settings::branch_for_month(s, month)?.settings;
    let employees = employees::list_with_targets(s, month)?
        .into_iter()
        .map(|e| EmpConfig { id: e.employee.id, name: e.employee.name, target: e.target, active: e.employee.active })
        .collect();
    Ok(MonthConfig {
        branch_target: b.branch_target,
        review_target: b.review_target,
        penalty_rate: b.penalty_rate,
        penalty_mode: b.penalty_mode,
        exclude_nobill: b.exclude_nobill,
        employees,
    })
}

fn month_bounds(month: &str) -> (String, String) {
    (format!("{month}-01"), format!("{month}-31"))
}

fn to_input(e: &StoredEntry) -> EntryInput {
    EntryInput {
        date: e.work_date.clone(),
        employee_id: e.employee_id,
        bill: e.values.bill,
        tt: e.values.tt,
        review_crm: e.values.review_crm,
        review_zalo: e.values.review_zalo,
        review_qr: e.values.review_qr,
        review_legacy: e.review_legacy,
        nobill: e.values.nobill,
        reason: e.values.reason.clone(),
    }
}

fn counter_map(rows: &[CounterEntry]) -> HashMap<String, CounterInput> {
    // Bản gốc chỉ có dòng quầy bù khi TT có giá trị; dòng chỉ có đánh giá tại quầy cũng được tính.
    rows.iter()
        .filter(|c| c.tt.is_some() || c.review_crm.is_some() || c.review_zalo.is_some() || c.review_qr.is_some())
        .map(|c| {
            let v = CounterInput { tt: c.tt, review_crm: c.review_crm, review_zalo: c.review_zalo, review_qr: c.review_qr };
            (c.work_date.clone(), v)
        })
        .collect()
}

/// Tính tháng, chỉ lấy các ngày trong [from, to].
fn compute_window(s: &Store, month: &str, from: &str, to: &str) -> Result<MonthModel> {
    let cfg = month_config(s, month)?;
    let inputs: Vec<EntryInput> = entries::list_range(s, from, to)?.iter().map(to_input).collect();
    let counter = counter_map(&entries::list_counter_range(s, from, to)?);
    let shift_dates: Vec<String> = shifts::list_month(s, month)?
        .into_iter()
        .map(|x| x.work_date)
        .filter(|d| d.as_str() >= from && d.as_str() <= to)
        .collect();
    Ok(calc::compute(&cfg, &inputs, &counter, month, &shift_dates))
}

pub fn month_model(s: &Store, month: &str) -> Result<MonthModel> {
    check_month(month)?;
    let (from, to) = month_bounds(month);
    compute_window(s, month, &from, &to)
}

// ---------------------------------------------------------------- nhập liệu theo ngày

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetRow {
    pub employee_id: i64,
    pub name: String,
    pub active: bool,
    pub target: i64,
    pub values: EntryValues,
    pub review_legacy: Option<i64>,
    pub legacy_flags: String,
    pub updated_at: Option<String>,
    /// Ô Số bill đã có giá trị (kể cả 0)
    pub entered: bool,
    pub day_pct: Option<i64>,
    pub day_status: Status,
    pub day_need: i64,
    pub day_review_pct: Option<i64>,
    /// Lũy kế tháng tính tới ngày này (gồm cả ngày này)
    pub month_pct: Option<i64>,
    pub month_status: Status,
    pub anomalies: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DaySheet {
    pub date: String,
    pub weekday: String,
    pub shift: Shift,
    pub settings: BranchSettings,
    pub rows: Vec<SheetRow>,
    pub counter: Option<CounterEntry>,
    pub day: Option<Day>,
    pub entered_count: usize,
    pub missing: Vec<String>,
    pub achieved_count: usize,
    pub below: Vec<String>,
    pub no_reason: Vec<String>,
    pub anomaly_count: usize,
}

pub fn weekday_vi(date: &str) -> String {
    let d = NaiveDate::parse_from_str(date, "%Y-%m-%d").expect("checked date");
    ["Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy", "Chủ nhật"][d.weekday().num_days_from_monday() as usize]
        .to_string()
}

pub fn day_sheet(s: &Store, date: &str) -> Result<DaySheet> {
    check_date(date)?;
    let month = &date[..7];
    // Lũy kế tháng tới hết ngày đang xem.
    let model = compute_window(s, month, &format!("{month}-01"), date)?;
    let settings = settings::branch_for_month(s, month)?.settings;
    let stored: HashMap<i64, StoredEntry> =
        entries::list_range(s, date, date)?.into_iter().map(|e| (e.employee_id, e)).collect();
    let day = model.days.get(date).cloned();
    let mut rows = Vec::new();
    for e in employees::list_with_targets(s, month)? {
        let id = e.employee.id;
        let st = stored.get(&id);
        if !e.employee.active && st.is_none() {
            continue;
        }
        let values = st.map(|x| x.values.clone()).unwrap_or_default();
        let ex = settings.exclude_nobill;
        let b = values.bill.unwrap_or(0).max(0);
        let nb = values.nobill.unwrap_or(0).max(0);
        let base = if ex { (b - nb).max(0) } else { b };
        let tt = values.tt.unwrap_or(0).max(0);
        let day_pct = calc::pct(tt, base);
        let reviews = values.review_crm.unwrap_or(0).max(0)
            + values.review_zalo.unwrap_or(0).max(0)
            + values.review_qr.unwrap_or(0).max(0)
            + st.and_then(|x| x.review_legacy).unwrap_or(0).max(0);
        let mt = model.total.emp.get(&id);
        let month_pct = mt.and_then(|m| m.pct);
        rows.push(SheetRow {
            employee_id: id,
            name: e.employee.name,
            active: e.employee.active,
            target: e.target,
            anomalies: entries::anomalies(&values),
            entered: values.bill.is_some(),
            review_legacy: st.and_then(|x| x.review_legacy),
            legacy_flags: st.map(|x| x.legacy_flags.clone()).unwrap_or_default(),
            updated_at: st.map(|x| x.updated_at.clone()),
            values,
            day_pct,
            day_status: calc::status(day_pct, e.target),
            day_need: if base > 0 { (calc::min_needed(base, e.target) - tt).max(0) } else { 0 },
            day_review_pct: calc::pct(reviews, base),
            month_pct,
            month_status: calc::status(month_pct, e.target),
        });
    }
    let missing = rows.iter().filter(|r| r.active && !r.entered).map(|r| r.name.clone()).collect::<Vec<_>>();
    let below = rows
        .iter()
        .filter(|r| matches!(r.day_status, Status::Warn | Status::Bad))
        .map(|r| format!("{} (cần thêm {} TT)", r.name, r.day_need))
        .collect::<Vec<_>>();
    let no_reason = rows
        .iter()
        .filter(|r| r.values.nobill.unwrap_or(0) > 0 && r.values.reason.trim().is_empty())
        .map(|r| r.name.clone())
        .collect();
    Ok(DaySheet {
        date: date.into(),
        weekday: weekday_vi(date),
        shift: shifts::get(s, date)?,
        settings,
        counter: entries::get_counter(s, date)?,
        day,
        entered_count: rows.iter().filter(|r| r.entered).count(),
        achieved_count: rows.iter().filter(|r| r.day_status == Status::Ok).count(),
        anomaly_count: rows.iter().map(|r| r.anomalies.len()).sum(),
        missing,
        below,
        no_reason,
        rows,
    })
}

// ---------------------------------------------------------------- dashboard theo khoảng ngày

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RangeEmp {
    pub id: i64,
    pub name: String,
    pub active: bool,
    pub target: i64,
    pub bill: i64,
    pub nb: i64,
    pub base: i64,
    pub tt: i64,
    pub reviews: Reviews,
    pub review: i64,
    pub pct: Option<i64>,
    pub review_pct: Option<i64>,
    pub source_pct: SourcePct,
    pub status: Status,
    pub need: i64,
    pub penalty: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RangeDay {
    pub date: String,
    pub tot_bill: i64,
    pub tot_base: i64,
    pub tot_nb: i64,
    pub emp_tt: i64,
    pub qb: i64,
    pub qb_reviews: Reviews,
    pub tot_tt: i64,
    pub reviews: Reviews,
    pub tot_review: i64,
    pub tot_pct: Option<i64>,
    pub review_pct: Option<i64>,
    pub source_pct: SourcePct,
    pub branch_target: i64,
    pub shift_status: shifts::ShiftStatus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RangeSummary {
    pub from: String,
    pub to: String,
    pub months: Vec<String>,
    pub days: Vec<RangeDay>,
    pub emps: Vec<RangeEmp>,
    pub tot_bill: i64,
    pub tot_base: i64,
    pub tot_nb: i64,
    pub emp_tt: i64,
    pub qb: i64,
    /// Đánh giá tại quầy (đã gồm trong `reviews`)
    pub qb_reviews: Reviews,
    pub tot_tt: i64,
    pub reviews: Reviews,
    pub tot_review: i64,
    pub tot_pct: Option<i64>,
    pub review_pct: Option<i64>,
    pub source_pct: SourcePct,
    /// Cấu hình của tháng cuối trong khoảng
    pub branch_target: i64,
    pub review_target: i64,
    pub penalty_rate: i64,
    pub penalty_mode: PenaltyMode,
    /// Tổng phạt tạm tính = tổng phạt từng tháng (mỗi tháng chỉ tính các ngày nằm trong khoảng)
    pub penalty: i64,
    pub achieved: usize,
    pub not_achieved: usize,
}

fn months_between(from: &str, to: &str) -> Vec<String> {
    let mut out = Vec::new();
    let (mut y, mut m): (i32, u32) = (from[..4].parse().unwrap(), from[5..7].parse().unwrap());
    let end = &to[..7];
    loop {
        let cur = format!("{y:04}-{m:02}");
        if cur.as_str() > end {
            break;
        }
        out.push(cur);
        m += 1;
        if m == 13 {
            m = 1;
            y += 1;
        }
    }
    out
}

/// Tổng hợp cho Dashboard. Với khoảng đúng bằng một tháng, kết quả trùng `month_model`.
pub fn range_summary(s: &Store, from: &str, to: &str) -> Result<RangeSummary> {
    check_date(from)?;
    check_date(to)?;
    if from > to {
        return invalid("Ngày bắt đầu phải trước ngày kết thúc.");
    }
    let months = months_between(from, to);
    if months.len() > 36 {
        return invalid("Khoảng thời gian tối đa 36 tháng.");
    }
    let mut emps: BTreeMap<i64, RangeEmp> = BTreeMap::new();
    let mut order: Vec<i64> = Vec::new();
    let mut days = Vec::new();
    let mut penalty = 0;
    let mut qb = 0;
    let mut qb_reviews = Reviews::default();
    let mut last = BranchSettings::default();
    for month in &months {
        let model = compute_window(s, month, from, to)?;
        let shift_list: HashMap<String, shifts::ShiftStatus> =
            shifts::list_month(s, month)?.into_iter().map(|x| (x.work_date, x.status)).collect();
        last = settings::branch_for_month(s, month)?.settings;
        penalty += model.total.penalty;
        qb += model.total.qb;
        qb_reviews.add(&model.total.qb_reviews);
        for d in &model.dates {
            let day = &model.days[d];
            days.push(RangeDay {
                date: d.clone(),
                tot_bill: day.tot_bill,
                tot_base: day.tot_base,
                tot_nb: day.tot_nb,
                emp_tt: day.emp_tt,
                qb: day.qb,
                qb_reviews: day.qb_reviews,
                tot_tt: day.tot_tt,
                reviews: day.reviews,
                tot_review: day.tot_review,
                tot_pct: day.tot_pct,
                review_pct: day.review_pct,
                source_pct: day.source_pct,
                branch_target: model.bt,
                shift_status: shift_list.get(d).copied().unwrap_or(shifts::ShiftStatus::None),
            });
        }
        for e in &model.emps {
            let t = &model.total.emp[&e.id];
            let r = emps.entry(e.id).or_insert_with(|| {
                order.push(e.id);
                RangeEmp {
                    id: e.id,
                    name: e.name.clone(),
                    active: e.active,
                    target: e.target,
                    bill: 0,
                    nb: 0,
                    base: 0,
                    tt: 0,
                    reviews: Reviews::default(),
                    review: 0,
                    pct: None,
                    review_pct: None,
                    source_pct: SourcePct::default(),
                    status: Status::None,
                    need: 0,
                    penalty: 0,
                }
            });
            r.target = e.target;
            r.bill += t.bill;
            r.nb += t.nb;
            r.base += t.base;
            r.tt += t.tt;
            r.reviews.crm += t.reviews.crm;
            r.reviews.zalo += t.reviews.zalo;
            r.reviews.qr += t.reviews.qr;
            r.reviews.legacy += t.reviews.legacy;
            r.penalty += t.penalty;
        }
    }
    let mut out_emps = Vec::new();
    for id in order {
        let mut r = emps.remove(&id).unwrap();
        r.review = r.reviews.total();
        r.pct = calc::pct(r.tt, r.base);
        r.review_pct = calc::pct(r.review, r.base);
        r.source_pct = r.reviews.pcts(r.base);
        r.status = calc::status(r.pct, r.target);
        r.need = if r.base > 0 { (calc::min_needed(r.base, r.target) - r.tt).max(0) } else { 0 };
        out_emps.push(r);
    }
    let sum = |f: fn(&RangeEmp) -> i64| out_emps.iter().map(f).sum::<i64>();
    let reviews = Reviews {
        crm: sum(|e| e.reviews.crm) + qb_reviews.crm,
        zalo: sum(|e| e.reviews.zalo) + qb_reviews.zalo,
        qr: sum(|e| e.reviews.qr) + qb_reviews.qr,
        legacy: sum(|e| e.reviews.legacy),
    };
    let tot_base = sum(|e| e.base);
    let emp_tt = sum(|e| e.tt);
    Ok(RangeSummary {
        from: from.into(),
        to: to.into(),
        months,
        tot_bill: sum(|e| e.bill),
        tot_nb: sum(|e| e.nb),
        tot_base,
        emp_tt,
        qb,
        qb_reviews,
        tot_tt: emp_tt + qb,
        tot_review: reviews.total(),
        reviews,
        tot_pct: calc::pct(emp_tt + qb, tot_base),
        review_pct: calc::pct(reviews.total(), tot_base),
        source_pct: reviews.pcts(tot_base),
        branch_target: last.branch_target,
        review_target: last.review_target,
        penalty_rate: last.penalty_rate,
        penalty_mode: last.penalty_mode,
        penalty,
        achieved: out_emps.iter().filter(|e| e.status == Status::Ok).count(),
        not_achieved: out_emps.iter().filter(|e| matches!(e.status, Status::Warn | Status::Bad)).count(),
        emps: out_emps,
        days,
    })
}
