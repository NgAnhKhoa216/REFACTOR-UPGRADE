import * as React from 'react';
import { History } from 'lucide-react';
import { api, type RangeSummary, type Shift, type ShiftEvent } from '@/lib/api';
import { useApp } from '@/app';
import { PageHeader } from '@/shell';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { ReopenDialog } from '@/pages/entry';
import { P, fmtDate, fmtMonth, fmtTime, monthOf, monthRange, statusText, todayKey, weekdayOf } from '@/lib/format';

export function ShiftsPage() {
  const app = useApp();
  const [month, setMonth] = React.useState(monthOf(todayKey()));
  const [shifts, setShifts] = React.useState<Shift[]>([]);
  const [sum, setSum] = React.useState<RangeSummary | null>(null);
  const [reopen, setReopen] = React.useState<string | null>(null);
  const [history, setHistory] = React.useState<{ date: string; events: ShiftEvent[] } | null>(null);

  const load = React.useCallback(() => {
    api.shiftsMonth(month).then(setShifts);
    const [a, b] = monthRange(month);
    api.rangeSummary(a, b).then(setSum);
  }, [month]);
  React.useEffect(load, [load, app.dataVersion]);

  // Gồm cả ngày chỉ có số liệu mà không có ca (dữ liệu cũ).
  const dates = Array.from(new Set([...shifts.map((s) => s.workDate), ...(sum?.days.map((d) => d.date) ?? [])])).sort().reverse();
  const byDate = Object.fromEntries(shifts.map((s) => [s.workDate, s]));
  const dayOf = Object.fromEntries((sum?.days ?? []).map((d) => [d.date, d]));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Quản lý ca" desc={`Các ca ${fmtMonth(month).toLowerCase()}. Mở lại ca đã kết cần quyền quản lý.`}>
        <Field label="Tháng"><Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-40" /></Field>
        <Button onClick={() => app.go('entry', { date: todayKey() })}>Ca hôm nay</Button>
      </PageHeader>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm">
          <thead>
            <tr className="border-b bg-surface-2 text-left text-xs text-muted">
              <th className="px-4 py-2 font-medium">Ngày</th><th className="font-medium">Trạng thái</th><th className="font-medium">Mở ca</th>
              <th className="font-medium">Kết ca</th><th className="text-right font-medium">Bill</th><th className="text-right font-medium">TT</th>
              <th className="text-right font-medium">Tỷ lệ TT</th><th className="px-4 text-right font-medium">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {dates.map((d) => {
              const s = byDate[d];
              const D = dayOf[d];
              return (
                <tr key={d} className="border-b border-border-soft">
                  <td className="px-4 py-2"><div className="font-medium">{fmtDate(d)}</div><div className="text-xs text-muted">{weekdayOf(d)}</div></td>
                  <td>{!s ? <Badge>Chỉ có số liệu</Badge> : s.status === 'open' ? <Badge tone="ok">Đang mở</Badge> : <Badge>Đã kết</Badge>}</td>
                  <td>{s?.imported ? 'Nhập từ bảng cũ' : s ? <>{fmtTime(s.openedAt)}<div className="text-xs text-muted">{s.openedBy}</div></> : '–'}</td>
                  <td>{s?.status === 'closed' && !s.imported ? <>{fmtTime(s.closedAt)}<div className="text-xs text-muted">{s.closedBy}</div></> : '–'}</td>
                  <td className="num text-right">{D?.totBill ?? 0}</td>
                  <td className="num text-right">{D?.totTt ?? 0}</td>
                  <td className={`num text-right font-semibold ${statusText[D?.totPct == null ? 'none' : D.totPct >= D.branchTarget ? 'ok' : 'bad']}`}>{P(D?.totPct)}</td>
                  <td className="px-4 text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => app.go('entry', { date: d })}>{s?.status === 'open' ? 'Nhập' : 'Xem'}</Button>
                      {s && <Button size="sm" variant="ghost" title="Nhật ký ca" onClick={async () => setHistory({ date: d, events: await api.shiftEvents(d) })}><History /></Button>}
                      {s?.status === 'closed' && <Button size="sm" variant="ghost" onClick={async () => (await app.requireManager()) && setReopen(d)}>Mở lại</Button>}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!dates.length && <tr><td colSpan={8} className="py-10 text-center text-muted">Chưa có ca nào trong tháng.</td></tr>}
          </tbody>
        </table>
      </Card>
      {reopen && <ReopenDialog date={reopen} onClose={() => setReopen(null)} onDone={() => { setReopen(null); app.bump(); load(); }} />}
      {history && (
        <Dialog open onOpenChange={(o) => !o && setHistory(null)}>
          <DialogContent title={`Nhật ký ca ${fmtDate(history.date)}`}>
            {history.events.length === 0 ? <p className="text-sm text-muted">Không có nhật ký (ca nhập từ bản cũ).</p> : (
              <ol className="flex flex-col gap-2 text-sm">
                {history.events.map((e, i) => (
                  <li key={i} className="rounded-md bg-surface-2 px-3 py-2">
                    <b>{{ open: 'Mở ca', close: 'Kết ca', reopen: 'Mở lại ca' }[e.action]}</b> · {fmtTime(e.at)} · {e.byName ?? '–'}
                    {e.reason && <div className="text-muted">Lý do: {e.reason}</div>}
                  </li>
                ))}
              </ol>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
