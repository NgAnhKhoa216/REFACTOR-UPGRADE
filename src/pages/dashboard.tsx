import * as React from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Info } from 'lucide-react';
import { api, errText, type DaySheet, type Employee, type MonthModel, type RangeEmp, type RangeSummary, type Reviews } from '@/lib/api';
import { useApp } from '@/app';
import { PageHeader } from '@/shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Select } from '@/components/ui/input';
import { Stat } from '@/pages/entry';
import { CountBars, EmployeeBars, PctLine, ProgressLine, SourceCompare, SourceStack } from '@/components/charts';
import { P, fmtDate, fmtShort, fmtVnd, monthOf, monthRange, statusText, todayKey } from '@/lib/format';
import { cn } from '@/lib/utils';

export type Mode = 'month' | 'day' | 'range';

export function useRangeFilter() {
  const today = todayKey();
  const [mode, setMode] = React.useState<Mode>('month');
  const [month, setMonth] = React.useState(monthOf(today));
  const [day, setDay] = React.useState(today);
  const [from, setFrom] = React.useState(monthRange(monthOf(today))[0]);
  const [to, setTo] = React.useState(today);
  const [employeeId, setEmployeeId] = React.useState<number | null>(null);
  const [lo, hi] = mode === 'month' ? monthRange(month) : mode === 'day' ? [day, day] : [from, to];
  return { mode, setMode, month, setMonth, day, setDay, from, setFrom, to, setTo, employeeId, setEmployeeId, lo, hi };
}

export function FilterBar({ f, employees }: { f: ReturnType<typeof useRangeFilter>; employees: Employee[] }) {
  return (
    <>
      <Field label="Xem theo">
        <Select value={f.mode} onChange={(e) => f.setMode(e.target.value as Mode)}>
          <option value="month">Tháng</option>
          <option value="day">Ngày</option>
          <option value="range">Khoảng thời gian</option>
        </Select>
      </Field>
      {f.mode === 'month' && (
        <Field label="Tháng"><Input type="month" value={f.month} onChange={(e) => e.target.value && f.setMonth(e.target.value)} className="w-40" /></Field>
      )}
      {f.mode === 'day' && (
        <Field label="Ngày"><Input type="date" value={f.day} onChange={(e) => e.target.value && f.setDay(e.target.value)} className="w-40" /></Field>
      )}
      {f.mode === 'range' && (
        <>
          <Field label="Từ ngày"><Input type="date" value={f.from} onChange={(e) => e.target.value && f.setFrom(e.target.value)} className="w-40" /></Field>
          <Field label="Đến ngày"><Input type="date" value={f.to} onChange={(e) => e.target.value && f.setTo(e.target.value)} className="w-40" /></Field>
        </>
      )}
      <Field label="Nhân viên">
        <Select value={f.employeeId ?? ''} onChange={(e) => f.setEmployeeId(e.target.value ? Number(e.target.value) : null)} className="w-48">
          <option value="">Toàn chi nhánh</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.name}{e.active ? '' : ' (đã nghỉ)'}</option>)}
        </Select>
      </Field>
    </>
  );
}

const pctOf = (n: number, d: number) => (d > 0 ? Math.round((n * 100) / d) : null); // cùng công thức pct() của backend, chỉ để vẽ đường lũy kế

export function Dashboard() {
  const app = useApp();
  const f = useRangeFilter();
  const [data, setData] = React.useState<RangeSummary | null>(null);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [models, setModels] = React.useState<MonthModel[]>([]);
  const [today, setToday] = React.useState<DaySheet | null>(null);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    api.employees(monthOf(f.hi)).then(setEmployees).catch(() => {});
    api.rangeSummary(f.lo, f.hi).then((d) => { setData(d); setError(''); }, (e) => setError(errText(e)));
    api.daySheet(todayKey()).then(setToday).catch(() => setToday(null));
  }, [f.lo, f.hi, app.dataVersion]);

  // Chuỗi theo ngày của một nhân viên lấy từ model từng tháng.
  React.useEffect(() => {
    if (f.employeeId == null || !data) return setModels([]);
    Promise.all(data.months.map((m) => api.monthModel(m))).then(setModels).catch(() => setModels([]));
  }, [f.employeeId, data]);

  if (error) return <p className="text-bad">{error}</p>;
  if (!data) return <p className="text-muted">Đang tải…</p>;

  const emp = f.employeeId != null ? data.emps.find((e) => e.id === f.employeeId) ?? null : null;
  const empDays = emp
    ? models.flatMap((m) => m.dates.filter((d) => d >= f.lo && d <= f.hi).map((d) => ({ d, r: m.days[d].emp[String(emp.id)] }))).filter((x) => x.r)
    : [];

  // Chuỗi biểu đồ
  const daily = emp
    ? empDays.map(({ d, r }) => ({ x: fmtShort(d), pct: r.pct, bill: r.bill, ...r.reviews, base: r.base, tt: r.tt }))
    : data.days.map((d) => ({ x: fmtShort(d.date), pct: d.totPct, bill: d.totBill, ...d.reviews, base: d.totBase, tt: d.totTt }));
  let cb = 0, ct = 0;
  const progress = daily.map((d) => { cb += d.base; ct += d.tt; return { x: d.x, cum: pctOf(ct, cb) }; });
  const target = emp ? emp.target : data.branchTarget;
  const reviews: Reviews = emp ? emp.reviews : data.reviews;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Dashboard" desc={`${fmtDate(f.lo)} – ${fmtDate(f.hi)}${emp ? ` · ${emp.name}` : ' · toàn chi nhánh'}`}>
        <FilterBar f={f} employees={employees} />
      </PageHeader>

      <Alerts data={data} today={today} unsaved={app.unsaved} onGo={(d) => app.go('entry', { date: d })} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Tổng số bill" value={emp ? emp.bill : data.totBill} sub={`${(emp ? emp.nb : data.totNb)} bill BH không TT`} />
        <Stat label="Tổng TT xin được" value={emp ? emp.tt : data.totTt} sub={emp ? undefined : `Nhân viên ${data.empTt} · Quầy bù ${data.qb}`} />
        <Stat label="Tỷ lệ TT/Bill" value={P(emp ? emp.pct : data.totPct)}
          className={statusText[(emp ? emp.pct : data.totPct) == null ? 'none' : (emp ? emp.pct! : data.totPct!) >= target ? 'ok' : 'bad']} />
        <Stat label={emp ? 'Target cá nhân' : 'Target chi nhánh'} value={`${target}%`} />
        <Stat label="Tổng đánh giá" value={emp ? emp.review : data.totReview} sub={`Tỷ lệ ${P(emp ? emp.reviewPct : data.reviewPct)} · Target ${data.reviewTarget}%`} />
        <Stat label="Tiền phạt tạm tính" value={fmtVnd(emp ? emp.penalty : data.penalty)} className={(emp ? emp.penalty : data.penalty) ? 'text-bad' : 'text-ok'} sub={`${fmtVnd(data.penaltyRate)} / ${data.penaltyMode === 'tt' ? 'TT thiếu' : 'điểm % thiếu'}`} />
        <Stat label="Đánh giá App CRM" value={reviews.crm} />
        <Stat label="Đánh giá Zalo" value={reviews.zalo} />
        <Stat label="Đánh giá QR" value={reviews.qr} />
        {reviews.legacy > 0 && <Stat label="ĐG chưa phân loại (cũ)" value={reviews.legacy} sub="Dữ liệu bản HTML, không rõ nguồn" />}
        <Stat label="Nhân viên đạt Target" value={data.achieved} className="text-ok" />
        <Stat label="Nhân viên chưa đạt" value={data.notAchieved} className={data.notAchieved ? 'text-bad' : ''} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Tỷ lệ TT/Bill theo ngày" note={emp ? emp.name : 'Toàn chi nhánh, gồm quầy bù'}>
          <PctLine data={daily} target={target} label="Tỷ lệ TT" />
        </ChartCard>
        <ChartCard title="Số bill theo ngày" note={emp ? emp.name : 'Toàn chi nhánh'}>
          <CountBars data={daily.map((d) => ({ x: d.x, v: d.bill }))} label="Số bill" />
        </ChartCard>
        <ChartCard title="Đánh giá theo nguồn mỗi ngày">
          <SourceStack data={daily} />
        </ChartCard>
        <ChartCard title="So sánh App CRM, Zalo và QR" note={`Tổng ${reviews.crm + reviews.zalo + reviews.qr + reviews.legacy} đánh giá`}>
          <SourceCompare totals={reviews} />
        </ChartCard>
        <ChartCard title="Hiệu suất TT từng nhân viên" note="Màu theo trạng thái so với Target cá nhân">
          <EmployeeBars data={data.emps.map((e) => ({ name: e.name, pct: e.pct, target: e.target, status: e.status }))} />
        </ChartCard>
        <ChartCard title="Tiến độ hoàn thành Target" note="Tỷ lệ TT lũy kế từ đầu kỳ tới từng ngày">
          <ProgressLine data={progress} target={target} />
        </ChartCard>
      </div>

      <Ranking rows={data.emps} highlight={f.employeeId} />
    </div>
  );
}

function ChartCard({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle>{note && <span className="text-xs text-muted">{note}</span>}</CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Alerts({ data, today, unsaved, onGo }: { data: RangeSummary; today: DaySheet | null; unsaved: number; onGo: (d: string) => void }) {
  const items: { tone: 'bad' | 'warn'; text: string; date?: string }[] = [];
  if (unsaved > 0) items.push({ tone: 'bad', text: `${unsaved} dòng số liệu chưa lưu được ở màn Nhập số liệu.`, date: todayKey() });
  const below = data.emps.filter((e) => e.status === 'warn' || e.status === 'bad');
  if (below.length) items.push({ tone: below.some((e) => e.status === 'bad') ? 'bad' : 'warn', text: `${below.length} nhân viên chưa đạt Target: ${below.map((e) => `${e.name} (${P(e.pct)}/${e.target}%)`).join(', ')}` });
  if (data.totPct != null && data.totPct < data.branchTarget) items.push({ tone: 'bad', text: `Tỷ lệ TT chi nhánh ${data.totPct}% thấp hơn mục tiêu ${data.branchTarget}%.` });
  if (today) {
    if (today.shift.status === 'none') items.push({ tone: 'warn', text: 'Hôm nay chưa mở ca.', date: today.date });
    else if (today.shift.status === 'open' && today.missing.length) items.push({ tone: 'warn', text: `Hôm nay còn ${today.missing.length} nhân viên chưa nhập: ${today.missing.join(', ')}`, date: today.date });
  }
  const openOld = data.days.filter((d) => d.shiftStatus === 'open' && d.date < todayKey());
  openOld.forEach((d) => items.push({ tone: 'warn', text: `Ca ngày ${fmtDate(d.date)} chưa kết thúc.`, date: d.date }));
  // Bill không lấy TT tăng bất thường: ngày gần nhất gấp đôi trung bình các ngày trước và từ 3 bill trở lên.
  const nb = data.days.filter((d) => d.totBill > 0);
  if (nb.length >= 4) {
    const last = nb[nb.length - 1];
    const avg = nb.slice(0, -1).reduce((a, d) => a + d.totNb, 0) / (nb.length - 1);
    if (last.totNb >= 3 && last.totNb > avg * 2) items.push({ tone: 'warn', text: `Bill BH không TT ngày ${fmtDate(last.date)} là ${last.totNb}, cao bất thường (trung bình ${avg.toFixed(1)}).`, date: last.date });
  }
  if (!items.length) {
    return <div className="flex items-center gap-2 rounded-lg border border-ok/30 bg-ok-soft px-4 py-2.5 text-sm text-ok"><CheckCircle2 className="size-4" />Không có cảnh báo.</div>;
  }
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><AlertTriangle className="size-4 text-warn" />Cảnh báo ({items.length})</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-1.5">
        {items.map((it, i) => (
          <div key={i} className={cn('flex items-start justify-between gap-3 rounded-md px-3 py-2 text-sm', it.tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')}>
            <span className="flex items-start gap-2"><Info className="mt-0.5 size-4 shrink-0" />{it.text}</span>
            {it.date && <button className="shrink-0 underline" onClick={() => onGo(it.date!)}>Mở nhập liệu</button>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

type SortKey = 'name' | 'bill' | 'tt' | 'pct' | 'target' | 'crm' | 'zalo' | 'qr' | 'review' | 'penalty' | 'status';
const COLS: [SortKey, string][] = [
  ['name', 'Nhân viên'], ['bill', 'Tổng bill'], ['tt', 'Tổng TT'], ['pct', 'Tỷ lệ TT'], ['target', 'Target'],
  ['crm', 'App CRM'], ['zalo', 'Zalo'], ['qr', 'QR'], ['review', 'Tổng ĐG'], ['penalty', 'Phạt tạm tính'], ['status', 'Trạng thái'],
];
const ORDER = { bad: 0, warn: 1, none: 2, ok: 3 };

export function Ranking({ rows, highlight }: { rows: RangeEmp[]; highlight?: number | null }) {
  const [sort, setSort] = React.useState<{ k: SortKey; desc: boolean }>({ k: 'pct', desc: true });
  const val = (r: RangeEmp, k: SortKey): number | string =>
    k === 'name' ? r.name : k === 'crm' || k === 'zalo' || k === 'qr' ? r.reviews[k] : k === 'status' ? ORDER[r.status] : k === 'pct' ? r.pct ?? -1 : (r[k] as number);
  const sorted = [...rows].sort((a, b) => {
    const x = val(a, sort.k), y = val(b, sort.k);
    const c = typeof x === 'string' ? x.localeCompare(String(y), 'vi') : x - (y as number);
    return sort.desc ? -c : c;
  });
  return (
    <Card>
      <CardHeader><CardTitle>Bảng xếp hạng nhân viên</CardTitle><span className="text-xs text-muted">Bấm tiêu đề cột để sắp xếp</span></CardHeader>
      <CardContent className="overflow-x-auto px-0 pb-0">
        <table className="w-full min-w-[960px] text-sm">
          <thead>
            <tr className="border-y bg-surface-2 text-xs text-muted">
              <th className="w-10 px-2 py-2 text-center font-medium">#</th>
              {COLS.map(([k, l]) => (
                <th key={k} className={cn('px-3 py-2 font-medium', k === 'name' || k === 'status' ? 'text-left' : 'text-right')}>
                  <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort((s) => ({ k, desc: s.k === k ? !s.desc : k !== 'name' }))}>
                    {l}{sort.k === k && (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r, i) => (
              <tr key={r.id} className={cn('border-b border-border-soft', highlight === r.id && 'bg-accent-soft')}>
                <td className="num px-2 py-2 text-center text-muted">{i + 1}</td>
                <td className="px-3 font-medium">{r.name}{!r.active && <span className="ml-1 text-xs text-muted">(đã nghỉ)</span>}</td>
                <td className="num px-3 text-right">{r.bill}</td>
                <td className="num px-3 text-right">{r.tt}</td>
                <td className={cn('num px-3 text-right font-semibold', statusText[r.status])}>{P(r.pct)}</td>
                <td className="num px-3 text-right">{r.target}%</td>
                <td className="num px-3 text-right">{r.reviews.crm}</td>
                <td className="num px-3 text-right">{r.reviews.zalo}</td>
                <td className="num px-3 text-right">{r.reviews.qr}</td>
                <td className="num px-3 text-right">{r.review}{r.reviews.legacy > 0 && <span className="text-xs text-muted"> (cũ {r.reviews.legacy})</span>}</td>
                <td className={cn('num px-3 text-right', r.penalty ? 'text-bad' : '')}>{fmtVnd(r.penalty)}</td>
                <td className="px-3">
                  {r.status === 'ok' ? <Badge tone="ok">Đạt</Badge> : r.status === 'none' ? <Badge>Chưa có bill</Badge> : <Badge tone={r.status}>Chưa đạt · cần {r.need} TT</Badge>}
                </td>
              </tr>
            ))}
            {!sorted.length && <tr><td colSpan={12} className="py-8 text-center text-muted">Chưa có số liệu.</td></tr>}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
