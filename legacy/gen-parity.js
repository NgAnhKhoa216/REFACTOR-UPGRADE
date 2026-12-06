// Sinh bộ dữ liệu đối chiếu: chạy hàm Calc.compute GỐC của bản HTML trên dữ liệu ngẫu nhiên
// và các ca biên, ghi input + kết quả ra JSON để test Rust (crates/core/tests/parity.rs) so sánh.
//
//   node legacy/gen-parity.js > crates/core/tests/fixtures/parity.json
'use strict';
const Calc = require('./calc.js');

let seed = 20261206;
function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
function int(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
function pick(arr) { return arr[int(0, arr.length - 1)]; }
function maybe(v, pNull) { return rnd() < pNull ? null : v; }

function randomCase(i) {
  const month = pick(['2026-10', '2026-11', '2026-12']);
  const nEmp = int(1, 9);
  const employees = [];
  for (let k = 0; k < nEmp; k++) {
    employees.push({ id: 'e' + k, name: 'NV ' + k, target: int(50, 150), active: rnd() < 0.8 });
  }
  const cfg = {
    employees,
    branchTarget: int(60, 120),
    dgTarget: int(10, 60),
    penaltyRate: pick([0, 10000, 50000, 75000]),
    excludeBH: rnd() < 0.5,
  };
  const entries = [];
  const shifts = {};
  const nDays = int(0, 12);
  for (let d = 0; d < nDays; d++) {
    // Có cả ngày thuộc tháng khác để kiểm tra lọc theo tháng.
    const m = rnd() < 0.9 ? month : pick(['2026-09', '2027-01']);
    const date = m + '-' + String(int(1, 28)).padStart(2, '0');
    if (rnd() < 0.7) shifts[date] = { date, month: m, status: pick(['open', 'closed']) };
    if (rnd() < 0.1) continue; // ngày chỉ có ca
    employees.forEach(function (e) {
      if (rnd() < 0.25) return;
      const bill = maybe(int(0, 40), 0.1);
      const nobill = rnd() < 0.3 ? maybe(int(0, rnd() < 0.15 ? 60 : Math.max(0, bill || 0)), 0.2) : null;
      entries.push({
        date, month: m, emp: e.id,
        bill, tt: maybe(int(0, 50), 0.1),
        dg: rnd() < 0.5 ? maybe(int(0, 30), 0.2) : null,
        nobill, reason: nobill ? pick(['Bill BH', '', 'Khách từ chối']) : '',
      });
    });
    // nhân viên không có trong danh sách: bản gốc bỏ qua
    if (rnd() < 0.1) entries.push({ date, month: m, emp: 'ghost', bill: 9, tt: 9, dg: 1 });
    if (rnd() < 0.6) entries.push({ date, month: m, emp: 'qb', tt: maybe(int(0, 20), 0.2) });
  }
  return { name: 'random-' + i, cfg, entries, shifts, month };
}

const edge = [
  // Dữ liệu mẫu tháng 11/2026 trong file HTML
  (function () {
    const emps = [['dudt', 95], ['linhln', 110], ['thiennha', 95], ['namnh', 90], ['thinhnht', 90], ['lamtn', 95], ['nghianv', 100], ['themtv', 95], ['ngoantt', 90], ['tinhnt', 95]];
    const days = {
      '2026-11-01': { qb: 4, e: { dudt: [8, 6], linhln: [1, 1], namnh: [8, 5], thinhnht: [8, 5], lamtn: [6, 6], nghianv: [8, 7], ngoantt: [8, 4], tinhnt: [6, 6] } },
      '2026-11-02': { qb: 12, e: { dudt: [5, 8], linhln: [10, 12], thiennha: [6, 4], thinhnht: [6, 5], lamtn: [5, 3], nghianv: [4, 4], themtv: [4, 3] } },
    };
    const entries = [], shifts = {};
    Object.keys(days).forEach(function (d) {
      shifts[d] = { date: d, month: '2026-11', status: 'closed', imported: true };
      Object.keys(days[d].e).forEach(function (id) { entries.push({ date: d, month: '2026-11', emp: id, bill: days[d].e[id][0], tt: days[d].e[id][1], dg: null }); });
      entries.push({ date: d, month: '2026-11', emp: 'qb', tt: days[d].qb });
    });
    return { name: 'sample-nov-2026', month: '2026-11', shifts, entries,
      cfg: { penaltyRate: 50000, branchTarget: 85, dgTarget: 30, employees: emps.map(function (x) { return { id: x[0], name: x[0].toUpperCase(), target: x[1] }; }) } };
  })(),
  // Làm tròn .5: 1/8 = 12.5% -> 13; 5/8 = 62.5% -> 63
  { name: 'round-half', month: '2026-12', shifts: {}, cfg: { employees: [{ id: 'a', name: 'A', target: 13 }, { id: 'b', name: 'B', target: 63 }] },
    entries: [{ date: '2026-12-01', month: '2026-12', emp: 'a', bill: 8, tt: 1 }, { date: '2026-12-01', month: '2026-12', emp: 'b', bill: 8, tt: 5 }] },
  // Bill BH không TT lớn hơn số bill, có trừ khi tính %
  { name: 'nobill-gt-bill', month: '2026-12', shifts: {}, cfg: { excludeBH: true, employees: [{ id: 'a', name: 'A', target: 95 }] },
    entries: [{ date: '2026-12-02', month: '2026-12', emp: 'a', bill: 3, tt: 2, nobill: 5, reason: 'Bill BH' }] },
  // Nhân viên đã nghỉ: chỉ có nobill thì bị ẩn; có TT thì hiện
  { name: 'inactive', month: '2026-12', shifts: { '2026-12-05': { date: '2026-12-05', month: '2026-12', status: 'open' } },
    cfg: { employees: [{ id: 'a', name: 'A', target: 95, active: false }, { id: 'b', name: 'B', target: 95, active: false }] },
    entries: [{ date: '2026-12-03', month: '2026-12', emp: 'a', bill: 0, tt: 0, nobill: 2 }, { date: '2026-12-03', month: '2026-12', emp: 'b', bill: 0, tt: 1 }] },
  // Số âm (dữ liệu hỏng) bị coi là 0
  { name: 'negative', month: '2026-12', shifts: {}, cfg: { employees: [{ id: 'a', name: 'A', target: 95 }] },
    entries: [{ date: '2026-12-04', month: '2026-12', emp: 'a', bill: -5, tt: -1, dg: -2 }, { date: '2026-12-04', month: '2026-12', emp: 'qb', tt: -3 }] },
];

const cases = edge.concat(Array.from({ length: 300 }, function (_, i) { return randomCase(i); }));
const out = cases.map(function (c) {
  return Object.assign({}, c, { expected: Calc.compute(c.cfg, c.entries, c.month, c.shifts) });
});
process.stdout.write(JSON.stringify(out));
