import * as React from 'react';
import { api, errText, type MonthModel, type SourcePct, type Status } from '@/lib/api';
import { useApp } from '@/app';
import { PageHeader } from '@/shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Field, Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Megaphone } from 'lucide-react';
import { P, fmtDate, fmtMonth, fmtVnd, monthOf, statusText, todayKey } from '@/lib/format';
import { cn } from '@/lib/utils';

type Metric = 'tt' | 'dg' | 'crm' | 'zalo' | 'qr';
const METRICS: [Metric, string][] = [['tt', 'Thông tin (TT)'], ['dg', 'Đánh giá (tổng)'], ['crm', 'App CRM'], ['zalo', 'Zalo'], ['qr', 'QR']];

// Trạng thái màu ô: cùng quy tắc status() của backend.
const st = (p: number | null, target: number): Status => (p == null ? 'none' : p >= target ? 'ok' : target - p <= 10 ? 'warn' : 'bad');

export function RateTable() {
  const app = useApp();
  const [month, setMonth] = React.useState(monthOf(todayKey()));
  const [metric, setMetric] = React.useState<Metric>('tt');
  const [m, setM] = React.useState<MonthModel | null>(null);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState(false);
  React.useEffect(() => {
    api.monthModel(month).then((x) => { setM(x); setError(''); }, (e) => setError(errText(e)));
  }, [month, app.dataVersion]);

  const tt = metric === 'tt';
  const pick = (r: { tt: number; review: number; reviews: { crm: number; zalo: number; qr: number } }) =>
    metric === 'tt' ? r.tt : metric === 'dg' ? r.review : r.reviews[metric];
  // Đánh giá tại quầy lễ tân (không thuộc nhân viên), chỉ hiện ở các chế độ đánh giá.
  const qv = (r: { crm: number; zalo: number; qr: number }) => (metric === 'dg' ? r.crm + r.zalo + r.qr : metric === 'tt' ? 0 : r[metric]);
  // Tỷ lệ từng nguồn so với Target ĐG chung (chưa có Target riêng từng nguồn).
  const pctOf = (r: { pct: number | null; reviewPct: number | null; sourcePct: SourcePct }) =>
    metric === 'tt' ? r.pct : metric === 'dg' ? r.reviewPct : r.sourcePct[metric];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Bảng tỷ lệ" desc={fmtMonth(month)}>
        <Field label="Tháng"><Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-40" /></Field>
        <div className="flex overflow-hidden rounded-md border">
          {METRICS.map(([k, l]) => (
            <button key={k} onClick={() => setMetric(k)} className={cn('h-9 px-3 text-sm', metric === k ? 'bg-accent-soft font-medium text-accent' : 'bg-surface text-muted hover:bg-surface-2')}>{l}</button>
          ))}
        </div>
        <Button variant="outline" disabled={!m || !m.dates.length} onClick={() => setNotice(true)}><Megaphone />Thông báo phạt</Button>
      </PageHeader>
      {m && notice && <PenaltyNotice m={m} branch={app.info.branchName} onClose={() => setNotice(false)} />}
      {error && <p className="text-bad">{error}</p>}
      {m && (!m.emps.length || !m.dates.length) && <Card className="p-8 text-center text-muted">Chưa có số liệu trong tháng này.</Card>}
      {m && m.emps.length > 0 && m.dates.length > 0 && (
        <>
          <div className="max-h-[70vh] overflow-auto rounded-lg border bg-surface">
            <table className="border-separate border-spacing-0 text-[13px]">
              <thead className="sticky top-0 z-20">
                <tr className="bg-surface-2">
                  <th rowSpan={2} className="sticky left-0 z-30 border-r border-b bg-surface-2 px-2 py-2">STT</th>
                  <th rowSpan={2} className="sticky left-10 z-30 min-w-28 border-r border-b bg-surface-2 px-2 text-left">Ngày</th>
                  {m.emps.map((e) => <th key={e.id} colSpan={3} className="border-r border-b px-2 py-1.5 whitespace-nowrap">{e.name}</th>)}
                  {tt ? <th colSpan={3} className="border-r border-b px-2">Quầy bù</th> : <th className="border-r border-b px-2">Quầy</th>}
                  <th colSpan={3} className="border-b px-2">Tổng cộng</th>
                </tr>
                <tr className="bg-surface-2 text-xs text-muted">
                  {m.emps.map((e) => (
                    <React.Fragment key={e.id}>
                      <th className="border-b px-2 py-1 font-medium">Bill</th><th className="border-b px-2 font-medium">{tt ? 'TT' : 'ĐG'}</th><th className="border-r border-b px-2 font-medium">%</th>
                    </React.Fragment>
                  ))}
                  {tt ? <><th className="border-b px-2 font-medium">TT</th><th className="border-b px-2 font-medium">Tỷ lệ</th><th className="border-r border-b px-2 font-medium">Thiếu</th></> : <th className="border-r border-b px-2 font-medium">ĐG</th>}
                  <th className="border-b px-2 font-medium">Bill</th><th className="border-b px-2 font-medium">{tt ? 'TT' : 'ĐG'}</th><th className="border-b px-2 font-medium">%</th>
                </tr>
              </thead>
              <tbody>
                {m.dates.map((d, i) => {
                  const D = m.days[d];
                  const tv = metric === 'tt' ? D.totTt : metric === 'dg' ? D.totReview : D.reviews[metric];
                  const tp = pctOf({ pct: D.totPct, reviewPct: D.reviewPct, sourcePct: D.sourcePct });
                  return (
                    <tr key={d} className="hover:bg-accent-soft/50">
                      <td className="num sticky left-0 border-r border-b border-border-soft bg-surface px-2 text-center text-muted">{i + 1}</td>
                      <td className="num sticky left-10 border-r border-b border-border-soft bg-surface px-2 py-1.5 whitespace-nowrap">{fmtDate(d)}</td>
                      {m.emps.map((e) => {
                        const r = D.emp[String(e.id)];
                        const v = pick(r);
                        if (r.bill === 0 && v === 0) return <React.Fragment key={e.id}><Dash /><Dash /><Dash last /></React.Fragment>;
                        const p = pctOf(r);
                        return (
                          <React.Fragment key={e.id}>
                            <Num v={r.bill} /><Num v={v} />
                            <td className={cn('num border-r border-b border-border-soft px-2 text-right font-medium', statusText[st(p, tt ? e.target : m.dt)])}>{P(p)}</td>
                          </React.Fragment>
                        );
                      })}
                      {!tt && <td className="num border-r border-b border-border-soft px-2 text-right">{qv(D.qbReviews) || '–'}</td>}
                      {tt && (D.totBill ? <><Num v={D.qb} /><td className="num border-b border-border-soft px-2 text-right">{P(D.qbPct)}</td><td className={cn('num border-r border-b border-border-soft px-2 text-right', D.short ? 'text-warn' : 'text-ok')}>{P(D.short)}</td></> : <><Dash /><Dash /><Dash last /></>)}
                      {D.totBill ? <><Num v={D.totBill} /><Num v={tv} /><td className={cn('num border-b border-border-soft px-2 text-right font-semibold', statusText[st(tp, tt ? m.bt : m.dt)])}>{P(tp)}</td></> : <><Dash /><Dash /><Dash /></>}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 z-20 font-semibold">
                <tr className="bg-accent-soft">
                  <td className="sticky left-0 bg-accent-soft" /><td className="sticky left-10 border-r bg-accent-soft px-2 py-1.5">TỔNG</td>
                  {m.emps.map((e) => {
                    const r = m.total.emp[String(e.id)];
                    const v = pick(r);
                    const p = pctOf(r);
                    return <React.Fragment key={e.id}><Num v={r.bill} /><Num v={v} /><td className={cn('num border-r px-2 text-right', statusText[st(p, tt ? e.target : m.dt)])}>{P(p)}</td></React.Fragment>;
                  })}
                  {!tt && <td className="num border-r px-2 text-right">{qv(m.total.qbReviews)}</td>}
                  {tt && <><Num v={m.total.qb} /><td className="num px-2 text-right">{P(m.total.qbPct)}</td><td className="num border-r px-2 text-right">{P(m.total.short)}</td></>}
                  <Num v={m.total.totBill} />
                  <Num v={metric === 'tt' ? m.total.totTt : metric === 'dg' ? m.total.totReview : m.total.reviews[metric]} />
                  <td className="num px-2 text-right">{P(pctOf({ pct: m.total.totPct, reviewPct: m.total.reviewPct, sourcePct: m.total.sourcePct }))}</td>
                </tr>
                <tr className="bg-foreground text-background">
                  <td className="sticky left-0 bg-foreground" /><td className="sticky left-10 bg-foreground px-2 py-1.5 whitespace-nowrap">PHẠT / TARGET</td>
                  {m.emps.map((e) => (
                    <React.Fragment key={e.id}>
                      <td colSpan={2} className="num whitespace-nowrap px-2 text-right">{tt ? fmtVnd(m.total.emp[String(e.id)].penalty) : '–'}</td>
                      <td className="num px-2 text-right">{tt ? e.target : m.dt}%</td>
                    </React.Fragment>
                  ))}
                  {tt ? <td colSpan={3} /> : <td />}
                  <td colSpan={2} className="num whitespace-nowrap px-2 text-right">{tt ? fmtVnd(m.total.penalty) : '–'}</td>
                  <td className="num px-2 text-right">{tt ? m.bt : m.dt}%</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs text-muted">
            {m.ex && 'Số bill dùng để tính % đã trừ bill BH không lấy TT. '}
            {tt
              ? `Phạt tạm tính = ${fmtVnd(m.rate)} × ${m.penaltyMode === 'tt' ? 'số TT còn thiếu để đạt Target' : 'số điểm % thấp hơn Target'}, tính trên lũy kế tháng. Tỷ lệ thiếu = Target chi nhánh trừ tỷ lệ TT của ngày.`
              : `Target đánh giá chung ${m.dt}% trên số bill. Đánh giá chưa tính phạt.${metric !== 'dg' ? ' Tỷ lệ từng nguồn đang so với Target đánh giá chung.' : ''}`}
            {m.total.reviews.legacy > 0 && ` Tháng này có ${m.total.reviews.legacy} đánh giá cũ chưa phân loại (chỉ tính trong "Đánh giá (tổng)").`}
          </p>
          <NobillList m={m} />
        </>
      )}
    </div>
  );
}

const Num = ({ v }: { v: number }) => <td className="num border-b border-border-soft px-2 text-right">{v}</td>;
const Dash = ({ last }: { last?: boolean }) => <td className={cn('border-b border-border-soft px-2 text-right text-muted', last && 'border-r')}>–</td>;

function NobillList({ m }: { m: MonthModel }) {
  const items: { d: string; name: string; nb: number; reason: string }[] = [];
  const by: Record<string, number> = {};
  [...m.dates].reverse().forEach((d) =>
    m.emps.forEach((e) => {
      const r = m.days[d].emp[String(e.id)];
      if (r.nb > 0) {
        items.push({ d, name: e.name, nb: r.nb, reason: r.reason.trim() });
        const k = r.reason.trim() || 'Chưa ghi lý do';
        by[k] = (by[k] ?? 0) + r.nb;
      }
    }),
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bill BH không lấy thông tin</CardTitle>
        <span className="text-xs text-muted">{m.total.totNb} bill{m.total.totNb ? (m.ex ? ', đã trừ khi tính %' : ', chưa trừ khi tính %') : ''}</span>
      </CardHeader>
      <CardContent>
        {!items.length ? (
          <p className="text-sm text-muted">Chưa có bill nào được ghi chú trong tháng.</p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap gap-1.5">{Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => <Badge key={k}>{k}: {v}</Badge>)}</div>
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted"><th className="py-1.5 font-medium">Ngày</th><th className="font-medium">Nhân viên</th><th className="text-right font-medium">Số bill</th><th className="pl-4 font-medium">Lý do</th></tr></thead>
              <tbody>
                {items.map((x, i) => (
                  <tr key={i} className="border-b border-border-soft">
                    <td className="num py-1.5">{fmtDate(x.d)}</td><td>{x.name}</td><td className="num text-right">{x.nb}</td>
                    <td className="pl-4">{x.reason || <span className="text-warn">Chưa ghi lý do</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Soạn nội dung thông báo phạt tháng từ số liệu backend (lũy kế tháng), để dán lên nhóm Messenger. */
export function penaltyNoticeText(m: MonthModel, branch: string): string {
  const last = m.dates[m.dates.length - 1];
  const rows = m.emps
    .map((e) => ({ e, t: m.total.emp[String(e.id)] }))
    .filter(({ t }) => t && t.pct != null);
  const fined = rows.filter(({ t }) => t.penalty > 0).sort((a, b) => b.t.penalty - a.t.penalty);
  const ok = rows.filter(({ t }) => t.penalty === 0);
  const rule = m.penaltyMode === 'tt' ? `mỗi TT thiếu phạt ${fmtVnd(m.rate)}` : `thiếu 1% so với Target phạt ${fmtVnd(m.rate)}`;
  const lines = [
    `📢 THÔNG BÁO PHẠT THÔNG TIN ${fmtMonth(m.month).toUpperCase()}`,
    `${branch} · số liệu lũy kế đến ngày ${fmtDate(last)}`,
    `Quy định: ${rule}.`,
    '',
  ];
  if (fined.length) {
    fined.forEach(({ e, t }, i) => {
      const gap = m.penaltyMode === 'tt' ? `thiếu ${t.need} TT` : `thiếu ${t.target - (t.pct ?? 0)}%`;
      lines.push(`${i + 1}. ${e.name}: ${t.pct}% / Target ${t.target}% (${gap}) → phạt ${fmtVnd(t.penalty)}`);
    });
    lines.push('', `Tổng tiền phạt: ${fmtVnd(m.total.penalty)}`);
  } else {
    lines.push('Tất cả nhân viên đều đạt Target, không ai bị phạt. 👏');
  }
  if (ok.length && fined.length) lines.push(`Đạt Target: ${ok.map(({ e }) => e.name).join(', ')} 👏`);
  return lines.join('\n');
}

function PenaltyNotice({ m, branch, onClose }: { m: MonthModel; branch: string; onClose: () => void }) {
  const app = useApp();
  const [text, setText] = React.useState(() => penaltyNoticeText(m, branch));
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ref.current?.select();
      document.execCommand('copy');
    }
    app.toast('Đã sao chép thông báo. Dán vào nhóm Messenger.', 'ok');
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Thông báo phạt" description="Có thể sửa nội dung trước khi sao chép." className="w-[640px]">
        <textarea ref={ref} value={text} onChange={(e) => setText(e.target.value)} className="h-80 w-full rounded-md border bg-surface p-3 text-sm" />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setText(penaltyNoticeText(m, branch))}>Soạn lại</Button>
          <Button onClick={copy}>Sao chép</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
