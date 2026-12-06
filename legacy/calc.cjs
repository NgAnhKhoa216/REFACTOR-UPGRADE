// Trích NGUYÊN VĂN từ legacy/original/Theo dõi TT_Bill.html (dòng 274-326). KHÔNG SỬA.
var Calc = (function () {
  function nz(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function pct(n, d) { return d > 0 ? Math.round(n * 100 / d) : null; }
  function minNeeded(bill, target) { return Math.max(0, Math.ceil((target - 0.5) * bill / 100 - 1e-9)); }
  function status(p, target) {
    if (p == null) return 'none';
    if (p >= target) return 'ok';
    return target - p <= 10 ? 'warn' : 'bad';
  }
  function compute(cfg, entries, month, shifts) {
    entries = entries || []; shifts = shifts || {};
    var by = {}, set = {};
    entries.forEach(function (e) {
      if (e && e.month === month && e.date) { (by[e.date] = by[e.date] || {})[e.emp] = e; set[e.date] = 1; }
    });
    Object.keys(shifts).forEach(function (d) { if (shifts[d] && shifts[d].month === month) set[d] = 1; });
    var dates = Object.keys(set).sort();
    var n = function (v) { return (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0; };
    var bt = nz(cfg.branchTarget, 85), dt = nz(cfg.dgTarget, 30), rate = nz(cfg.penaltyRate, 50000);
    var emps = (cfg.employees || []).filter(function (m) {
      if (m.active !== false) return true;
      return dates.some(function (d) { var e = by[d] && by[d][m.id]; return e && (n(e.bill) || n(e.tt) || n(e.dg)); });
    }).map(function (m) { return { id: m.id, name: m.name, target: nz(m.target, 95), active: m.active !== false }; });
    var ex = !!cfg.excludeBH, days = {};
    dates.forEach(function (d) {
      var row = {}, tb = 0, tbe = 0, tnb = 0, tt = 0, tg = 0;
      emps.forEach(function (m) {
        var e = (by[d] || {})[m.id] || {}, b = n(e.bill), t = n(e.tt), g = n(e.dg), nb = n(e.nobill), eb = ex ? Math.max(0, b - nb) : b;
        row[m.id] = { bill: b, nb: nb, reason: String(e.reason || ''), base: eb, tt: t, dg: g, pct: pct(t, eb), dgPct: pct(g, eb) };
        tb += b; tbe += eb; tnb += nb; tt += t; tg += g;
      });
      var qb = n(((by[d] || {}).qb || {}).tt), totPct = pct(tt + qb, tbe);
      days[d] = { emp: row, qb: qb, qbPct: pct(qb, tbe), totBill: tb, totBase: tbe, totNB: tnb, totTT: tt + qb, totDG: tg, totPct: totPct,
        dgPct: pct(tg, tbe), short: totPct == null ? null : Math.max(0, bt - totPct) };
    });
    var total = { emp: {} }, TB = 0, TBE = 0, TNB = 0, TT = 0, TG = 0, QB = 0, pen = 0;
    emps.forEach(function (m) {
      var b = 0, nb = 0, base = 0, t = 0, g = 0;
      dates.forEach(function (d) { var r = days[d].emp[m.id]; b += r.bill; nb += r.nb; base += r.base; t += r.tt; g += r.dg; });
      var p = pct(t, base), penalty = p == null ? 0 : Math.max(0, m.target - p) * rate;
      total.emp[m.id] = { bill: b, nb: nb, base: base, tt: t, dg: g, pct: p, dgPct: pct(g, base), target: m.target, status: status(p, m.target),
        need: base > 0 ? Math.max(0, minNeeded(base, m.target) - t) : 0, penalty: penalty };
      TB += b; TBE += base; TNB += nb; TT += t; TG += g; pen += penalty;
    });
    dates.forEach(function (d) { QB += days[d].qb; });
    var totPct = pct(TT + QB, TBE);
    total.qb = QB; total.totBill = TB; total.totBase = TBE; total.totNB = TNB; total.totTT = TT + QB; total.empTT = TT; total.totDG = TG;
    total.totPct = totPct; total.qbPct = pct(QB, TBE); total.dgPct = pct(TG, TBE);
    total.short = totPct == null ? null : Math.max(0, bt - totPct); total.penalty = pen;
    return { month: month, dates: dates, emps: emps, days: days, total: total, bt: bt, dt: dt, rate: rate, ex: ex };
  }
  return { nz: nz, pct: pct, minNeeded: minNeeded, status: status, compute: compute };
})();
module.exports = Calc;
