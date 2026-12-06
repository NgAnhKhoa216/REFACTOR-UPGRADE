import * as React from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed, Loader2, Lock, LockOpen, Play, Search, XCircle } from 'lucide-react';
import { api, errText, type DaySheet, type EntryValues, type SheetRow, type Status } from '@/lib/api';
import { useApp, useRun } from '@/app';
import { PageHeader } from '@/shell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { P, fmtDate, fmtTime, statusText } from '@/lib/format';
import { cn } from '@/lib/utils';

const NUM_COLS = ['bill', 'tt', 'reviewCrm', 'reviewZalo', 'reviewQr', 'nobill'] as const;
type NumCol = (typeof NUM_COLS)[number];
type Draft = Record<NumCol, string> & { reason: string };
type RowState = { state: 'idle' | 'dirty' | 'saving' | 'saved' | 'error'; error?: string };
const REASONS = ['Bill BH', 'Khách từ chối', 'Khách vãng lai', 'Bill hủy / đổi trả'];
const COL_LABEL: Record<NumCol, string> = {
  bill: 'Số bill', tt: 'TT xin được', reviewCrm: 'ĐG App CRM', reviewZalo: 'ĐG Zalo', reviewQr: 'ĐG QR', nobill: 'Bill BH không TT',
};

function toDraft(v: EntryValues): Draft {
  const s = (n: number | null) => (n == null ? '' : String(n));
  return { bill: s(v.bill), tt: s(v.tt), reviewCrm: s(v.reviewCrm), reviewZalo: s(v.reviewZalo), reviewQr: s(v.reviewQr), nobill: s(v.nobill), reason: v.reason };
}

/** Kiểm tra giống backend (backend vẫn kiểm tra lại). */
function parseDraft(d: Draft): { values?: EntryValues; errors: Partial<Record<NumCol | 'reason', string>> } {
  const errors: Partial<Record<NumCol | 'reason', string>> = {};
  const out: Record<string, number | null> = {};
  for (const c of NUM_COLS) {
    const raw = d[c].trim();
    if (raw === '') out[c] = null;
    else if (!/^\d+$/.test(raw)) errors[c] = 'Chỉ nhập số nguyên không âm';
    else if (Number(raw) > 100000) errors[c] = 'Số quá lớn';
    else out[c] = Number(raw);
  }
  const nb = out.nobill ?? 0;
  if (!errors.nobill && nb > 0) {
    if (out.bill == null) errors.nobill = 'Nhập Số bill trước';
    else if (nb > (out.bill ?? 0)) errors.nobill = 'Lớn hơn Số bill';
  }
  if (d.reason.trim().length > 120) errors.reason = 'Tối đa 120 ký tự';
  if (Object.keys(errors).length) return { errors };
  return { errors, values: { ...(out as Omit<EntryValues, 'reason'>), reason: d.reason } };
}

const tone = (s: Status) => (s === 'ok' ? 'ok' : s === 'warn' ? 'warn' : s === 'bad' ? 'bad' : 'none');

const QB_EMPTY = { tt: '', reviewCrm: '', reviewZalo: '', reviewQr: '', note: '' };

export function EntryPage() {
  const app = useApp();
  const run = useRun();
  const date = app.workDate;
  const [sheet, setSheet] = React.useState<DaySheet | null>(null);
  const [loadError, setLoadError] = React.useState('');
  const [drafts, setDrafts] = React.useState<Record<number, Draft>>({});
  const [rows, setRows] = React.useState<Record<number, RowState>>({});
  const [lastSaved, setLastSaved] = React.useState<Date | null>(null);
  const [q, setQ] = React.useState('');
  const [filter, setFilter] = React.useState<'all' | 'missing' | 'below' | 'warn'>('all');
  const [operators, setOperators] = React.useState<string[]>([]);
  const [confirmClose, setConfirmClose] = React.useState(false);
  const [reopen, setReopen] = React.useState(false);
const [qbDraft, setQbDraft] = React.useState(QB_EMPTY);
  const [qbState, setQbState] = React.useState<RowState>({ state: 'idle' });

  const timers = React.useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const chains = React.useRef<Record<string, Promise<unknown>>>({});
  const rowsRef = React.useRef(rows);
  rowsRef.current = rows;
  const draftsRef = React.useRef(drafts);
  draftsRef.current = drafts;
  const qbRef = React.useRef(qbDraft);
  qbRef.current = qbDraft;
  const focused = React.useRef<number | 'qb' | null>(null);

  const load = React.useCallback(async () => {
    try {
      const s = await api.daySheet(date);
      setLoadError('');
      setSheet(s);
      // Chỉ cập nhật ô của dòng không đang sửa, để không ghi đè lúc người dùng gõ.
      setDrafts((prev) => {
        const next: Record<number, Draft> = {};
        for (const r of s.rows) {
          const st = rowsRef.current[r.employeeId]?.state;
          const busy = st === 'dirty' || st === 'saving' || st === 'error' || focused.current === r.employeeId;
          next[r.employeeId] = busy && prev[r.employeeId] ? prev[r.employeeId] : toDraft(r.values);
        }
        return next;
      });
      if (focused.current !== 'qb' && !['dirty', 'saving', 'error'].includes(qbStateRef.current.state)) {
        const c = s.counter;
        const str = (v: number | null | undefined) => (v == null ? '' : String(v));
        setQbDraft({ tt: str(c?.tt), reviewCrm: str(c?.reviewCrm), reviewZalo: str(c?.reviewZalo), reviewQr: str(c?.reviewQr), note: c?.note ?? '' });
      }
    } catch (e) {
      setLoadError(errText(e));
    }
  }, [date]);
  const qbStateRef = React.useRef(qbState);
  qbStateRef.current = qbState;

  React.useEffect(() => {
    setRows({});
    setQbState({ state: 'idle' });
    load();
  }, [load]);

  React.useEffect(() => {
    Promise.all([api.employees(date.slice(0, 7)), api.managerList()]).then(([e, m]) => {
      setOperators([...e.filter((x) => x.active).map((x) => x.name), ...m.filter((x) => x.active).map((x) => x.name)]);
    });
  }, [date]);

  const editable = sheet?.shift.status === 'open';
  const unsavedCount = Object.values(rows).filter((r) => r.state === 'dirty' || r.state === 'saving' || r.state === 'error').length + (['dirty', 'saving', 'error'].includes(qbState.state) ? 1 : 0);
  const errorCount = Object.values(rows).filter((r) => r.state === 'error').length + (qbState.state === 'error' ? 1 : 0);
  const savingCount = unsavedCount - errorCount;
  React.useEffect(() => app.setUnsaved(errorCount), [errorCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveRow = React.useCallback(
    (id: number) => {
      clearTimeout(timers.current[id]);
      delete timers.current[id];
      const d = draftsRef.current[id];
      if (!d) return Promise.resolve();
      const parsed = parseDraft(d);
      if (!parsed.values) {
        setRows((r) => ({ ...r, [id]: { state: 'error', error: Object.values(parsed.errors)[0] } }));
        return Promise.resolve();
      }
      setRows((r) => ({ ...r, [id]: { state: 'saving' } }));
      const values = parsed.values;
      const p = (chains.current[id] ?? Promise.resolve()).then(() =>
        api.entrySave(date, id, values, app.operator).then(
          () => {
            // Chỉ báo "đã lưu" sau khi database xác nhận.
            setRows((r) => ({ ...r, [id]: r[id]?.state === 'saving' ? { state: 'saved' } : r[id] }));
            setLastSaved(new Date());
            load();
          },
          (e) => setRows((r) => ({ ...r, [id]: { state: 'error', error: errText(e) } })),
        ),
      );
      chains.current[id] = p;
      return p;
    },
    [date, app.operator, load],
  );

  const saveQb = React.useCallback(() => {
    clearTimeout(timers.current.qb);
    delete timers.current.qb;
    const d = qbRef.current;
    const nums = [d.tt, d.reviewCrm, d.reviewZalo, d.reviewQr].map((v) => v.trim());
    if (nums.some((v) => v !== '' && !/^\d+$/.test(v))) {
      setQbState({ state: 'error', error: 'Chỉ nhập số nguyên không âm' });
      return Promise.resolve();
    }
    const [tt, reviewCrm, reviewZalo, reviewQr] = nums.map((v) => (v === '' ? null : Number(v)));
    setQbState({ state: 'saving' });
    const p = (chains.current.qb ?? Promise.resolve()).then(() =>
      api.counterSave(date, { tt, reviewCrm, reviewZalo, reviewQr, note: d.note }, app.operator).then(
        () => {
          setQbState({ state: 'saved' });
          setLastSaved(new Date());
          load();
        },
        (e) => setQbState({ state: 'error', error: errText(e) }),
      ),
    );
    chains.current.qb = p;
    return p;
  }, [date, app.operator, load]);

  const flushAll = React.useCallback(async () => {
    const ids = Object.keys(timers.current);
    await Promise.all(ids.map((k) => (k === 'qb' ? saveQb() : saveRow(Number(k)))));
    await Promise.all(Object.values(chains.current));
  }, [saveRow, saveQb]);

  // Rời màn hình: lưu ngay các ô đang chờ.
  const flushRef = React.useRef(flushAll);
  flushRef.current = flushAll;
  React.useEffect(() => () => void flushRef.current(), []);

  const change = (id: number, field: NumCol | 'reason', value: string) => {
    setDrafts((d) => ({ ...d, [id]: { ...d[id], [field]: value } }));
    setRows((r) => ({ ...r, [id]: { state: 'dirty' } }));
    clearTimeout(timers.current[id]);
    timers.current[id] = setTimeout(() => saveRow(id), 500);
  };
  const changeQb = (patch: Partial<typeof qbDraft>) => {
    setQbDraft((d) => ({ ...d, ...patch }));
    setQbState({ state: 'dirty' });
    clearTimeout(timers.current.qb);
    timers.current.qb = setTimeout(saveQb, 500);
  };

  const needOperator = () => {
    if (app.operator) return false;
    app.toast('Chọn "Người nhập liệu" trước.', 'warn');
    return true;
  };

  const openShift = async () => {
    if (needOperator()) return;
    if (await run(() => api.shiftOpen(date, app.operator), `Đã mở ca ${fmtDate(date)}`)) {
      app.bump();
      load();
    }
  };

  const visible = (sheet?.rows ?? []).filter((r) => {
    if (q && !r.name.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === 'missing') return r.active && !r.entered;
    if (filter === 'below') return r.dayStatus === 'warn' || r.dayStatus === 'bad';
    if (filter === 'warn') return r.anomalies.length > 0 || rows[r.employeeId]?.state === 'error';
    return true;
  });

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, rowIdx: number, col: number) => {
    const move = (dr: number) => {
      const el = document.querySelector<HTMLInputElement>(`[data-cell="${rowIdx + dr}-${col}"]`);
      if (el) {
        e.preventDefault();
        el.focus();
        el.select();
      }
    };
    if (e.key === 'Enter' || e.key === 'ArrowDown') move(e.shiftKey && e.key === 'Enter' ? -1 : 1);
    else if (e.key === 'ArrowUp') move(-1);
  };

  if (loadError) return <p className="text-bad">Không đọc được số liệu: {loadError}</p>;

  const shift = sheet?.shift;
  const day = sheet?.day;
  const statusBadge =
    shift?.status === 'open' ? <Badge tone="ok"><LockOpen className="size-3" />Đang mở</Badge>
    : shift?.status === 'closed' ? <Badge tone="none"><Lock className="size-3" />Đã kết ca</Badge>
    : <Badge tone="warn">Chưa mở</Badge>;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Nhập số liệu" desc="Nhập trực tiếp trên bảng. Enter hoặc ↓ xuống dòng, Tab sang ô kế bên. Số liệu tự lưu sau khi gõ." />

      {/* Phần A: thông tin ca */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-x-8 gap-y-3 pt-4">
          <Field label="Ngày làm việc">
            <Input type="date" value={date} onChange={(e) => e.target.value && (flushAll(), app.setWorkDate(e.target.value))} className="w-44" />
          </Field>
          <Info label="Thứ" value={sheet?.weekday ?? '–'} />
          <Info label="Trạng thái ca" value={statusBadge} />
          <Info label="Người mở ca" value={shift?.imported ? 'Nhập từ bảng cũ' : shift?.openedBy ?? '–'} />
          <Info label="Thời gian mở ca" value={fmtTime(shift?.openedAt)} />
          <Field label="Người nhập liệu">
            <Select value={app.operator} onChange={(e) => app.setOperator(e.target.value)} className={cn('w-48', !app.operator && 'border-warn')}>
              <option value="">— Chọn —</option>
              {operators.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </Field>
          <div className="ml-auto flex items-center gap-2">
            <SaveIndicator saving={savingCount} errors={errorCount} lastSaved={lastSaved} />
            {shift?.status === 'none' && (
              <Button onClick={openShift}><Play />Mở ca</Button>
            )}
            {shift?.status === 'open' && (
              <Button onClick={async () => { if (needOperator()) return; await flushAll(); setConfirmClose(true); }}>
                <Lock />Kết ca
              </Button>
            )}
            {shift?.status === 'closed' && (
              <Button variant="outline" onClick={async () => (await app.requireManager()) && setReopen(true)}>
                <LockOpen />Mở lại ca
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Phần D: tổng kết ca trực tiếp */}
      {sheet && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          <Stat label="Tổng số bill" value={day?.totBill ?? 0} sub={day?.totNb ? `${day.totNb} bill BH không TT${sheet.settings.excludeNobill ? ' (đã trừ khi tính %)' : ''}` : undefined} />
          <Stat label="TT nhân viên" value={day?.empTt ?? 0} />
          <Stat label="TT quầy bù" value={day?.qb ?? 0} />
          <Stat label="Tổng TT chi nhánh" value={day?.totTt ?? 0} />
          <Stat
            label="Tỷ lệ TT/Bill"
            value={P(day?.totPct)}
            sub={`Target chi nhánh ${sheet.settings.branchTarget}%`}
            className={day?.totPct == null ? '' : day.totPct >= sheet.settings.branchTarget ? 'text-ok' : 'text-bad'}
          />
          <Stat label="Tỷ lệ đánh giá" value={P(day?.reviewPct)} sub={`Target ${sheet.settings.reviewTarget}% · ${day?.totReview ?? 0} đánh giá`} />
          <Stat label="ĐG App CRM" value={day?.reviews.crm ?? 0} />
          <Stat label="ĐG Zalo" value={day?.reviews.zalo ?? 0} />
          <Stat label="ĐG QR" value={day?.reviews.qr ?? 0} />
          <Stat label="Đã nhập" value={`${sheet.enteredCount}/${sheet.rows.length}`} sub={sheet.missing.length ? `${sheet.missing.length} nhân viên chưa nhập` : 'Đủ nhân viên'} />
          <Stat label="Đạt Target" value={sheet.achievedCount} className="text-ok" />
          <Stat label="Chưa đạt Target" value={sheet.below.length} className={sheet.below.length ? 'text-bad' : ''} />
        </div>
      )}

      {/* Phần B: bảng nhập */}
      <Card>
        <CardHeader>
          <CardTitle>Số liệu nhân viên {sheet && `· ${sheet.weekday}, ${fmtDate(date)}`}</CardTitle>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute top-2.5 left-2.5 size-4 text-muted" />
              <Input placeholder="Tìm nhân viên" value={q} onChange={(e) => setQ(e.target.value)} className="h-8 w-52 pl-8" />
            </div>
            <Select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="h-8">
              <option value="all">Tất cả</option>
              <option value="missing">Chưa nhập</option>
              <option value="below">Chưa đạt Target</option>
              <option value="warn">Có cảnh báo / lỗi</option>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto px-0 pb-0">
          {!editable && sheet && (
            <p className="mx-4 mb-3 rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">
              {shift?.status === 'closed' ? 'Ca đã kết, số liệu đã khóa. Quản lý có thể mở lại ca để sửa.' : 'Chưa mở ca. Bấm "Mở ca" để bắt đầu nhập.'}
            </p>
          )}
          <datalist id="reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
          <table className="w-full min-w-[1050px] border-collapse text-sm">
            <thead>
              <tr className="border-y bg-surface-2 text-xs text-muted">
                <th className="w-10 px-2 py-2 text-center font-medium">STT</th>
                <th className="px-2 py-2 text-left font-medium">Nhân viên</th>
                {NUM_COLS.map((c) => (
                  <th key={c} className="w-[72px] px-1 py-2 text-right font-medium">{COL_LABEL[c]}</th>
                ))}
                <th className="w-[140px] px-2 py-2 text-left font-medium">Lý do</th>
                <th className="w-[80px] px-2 py-2 text-right font-medium">Tỷ lệ TT</th>
                <th className="w-[160px] px-2 py-2 text-left font-medium">Trạng thái</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <Row
                  key={r.employeeId}
                  idx={i}
                  r={r}
                  d={drafts[r.employeeId]}
                  st={rows[r.employeeId]}
                  editable={!!editable}
                  onChange={change}
                  onKey={onKey}
                  onFocus={() => (focused.current = r.employeeId)}
                  onBlur={() => {
                    focused.current = null;
                    if (timers.current[r.employeeId]) saveRow(r.employeeId);
                  }}
                />
              ))}
              {sheet && visible.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-muted">
                    {sheet.rows.length ? 'Không có nhân viên phù hợp bộ lọc.' : 'Chưa có nhân viên. Thêm ở mục Quản lý nhân viên.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Phần C: quầy lễ tân (quầy bù) */}
      <Card className="border-accent/40">
        <CardHeader>
          <CardTitle>Quầy lễ tân (quầy bù)</CardTitle>
          <span className="text-xs text-muted">TT và đánh giá xin thêm tại quầy, cộng vào tổng chi nhánh (không có bill riêng, không tính cho nhân viên nào).</span>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-4">
          {([['tt', 'TT quầy bù'], ['reviewCrm', 'ĐG App CRM'], ['reviewZalo', 'ĐG Zalo'], ['reviewQr', 'ĐG QR']] as const).map(([k, label]) => (
            <Field key={k} label={label}>
              <Input
                inputMode="numeric"
                className={cn('num w-28 text-right', qbState.state === 'error' && 'border-bad')}
                disabled={!editable}
                value={qbDraft[k]}
                onChange={(e) => changeQb({ [k]: e.target.value })}
                onFocus={() => (focused.current = 'qb')}
                onBlur={() => { focused.current = null; if (timers.current.qb) saveQb(); }}
              />
            </Field>
          ))}
          <Field label="Ghi chú" className="min-w-48 flex-1">
            <Input
              maxLength={200}
              disabled={!editable}
              value={qbDraft.note}
              onChange={(e) => changeQb({ note: e.target.value })}
              onFocus={() => (focused.current = 'qb')}
              onBlur={() => { focused.current = null; if (timers.current.qb) saveQb(); }}
            />
          </Field>
          <RowIcon st={qbState} />
          {day && <span className="text-sm text-muted">Tỷ lệ quầy bù: <b className="num text-foreground">{P(day.qbPct)}</b> · ĐG tại quầy: <b className="num text-foreground">{day.qbReviews.crm + day.qbReviews.zalo + day.qbReviews.qr}</b></span>}
        </CardContent>
      </Card>

      {sheet && confirmClose && (
        <CloseDialog
          sheet={sheet}
          unsaved={unsavedCount}
          onCancel={() => setConfirmClose(false)}
          onConfirm={async () => {
            await flushAll();
            if (Object.values(rowsRef.current).some((r) => r.state === 'error') || qbStateRef.current.state === 'error') {
              app.toast('Còn dòng chưa lưu được. Sửa lỗi trước khi kết ca.', 'bad');
              return;
            }
            if (await run(() => api.shiftClose(date, app.operator), `Đã kết ca ${fmtDate(date)}. Số liệu đã khóa.`)) {
              setConfirmClose(false);
              app.bump();
              load();
            }
          }}
        />
      )}
      {reopen && (
        <ReopenDialog
          date={date}
          onClose={() => setReopen(false)}
          onDone={() => {
            setReopen(false);
            app.bump();
            load();
          }}
        />
      )}
    </div>
  );
}

function Row({
  idx, r, d, st, editable, onChange, onKey, onFocus, onBlur,
}: {
  idx: number; r: SheetRow; d?: Draft; st?: RowState; editable: boolean;
  onChange: (id: number, f: NumCol | 'reason', v: string) => void;
  onKey: (e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) => void;
  onFocus: () => void; onBlur: () => void;
}) {
  if (!d) return null;
  const parsed = parseDraft(d);
  const nb = Number(d.nobill || 0);
  const missing = r.active && d.bill.trim() === '';
  return (
    <tr className={cn('border-b border-border-soft hover:bg-surface-2/60', missing && 'bg-warn-soft/40')}>
      <td className={cn('px-2 text-center text-muted num', missing && 'border-l-2 border-l-warn')}>{idx + 1}</td>
      <td className="px-2 py-1.5">
        <div className="font-medium">{r.name}{!r.active && <span className="ml-1 text-xs text-muted">(đã nghỉ)</span>}</div>
        <div className="text-xs text-muted">Target {r.target}% · Lũy kế tháng <span className={statusText[r.monthStatus]}>{P(r.monthPct)}</span></div>
        {r.reviewLegacy != null && <div className="text-xs text-legacy">ĐG cũ chưa phân loại: {r.reviewLegacy}</div>}
      </td>
      {NUM_COLS.map((c, ci) => (
        <td key={c} className="px-1 py-1">
          <input
            data-cell={`${idx}-${ci}`}
            aria-label={`${COL_LABEL[c]} của ${r.name}`}
            inputMode="numeric"
            disabled={!editable}
            value={d[c]}
            title={parsed.errors[c]}
            onChange={(e) => onChange(r.employeeId, c, e.target.value)}
            onKeyDown={(e) => onKey(e, idx, ci)}
            onFocus={(e) => { onFocus(); e.target.select(); }}
            onBlur={onBlur}
            className={cn(
              'num h-8 w-full rounded border bg-surface px-2 text-right disabled:border-transparent disabled:bg-transparent',
              parsed.errors[c] && 'border-bad bg-bad-soft',
            )}
          />
        </td>
      ))}
      <td className="px-1 py-1">
        <input
          data-cell={`${idx}-6`}
          aria-label={`Lý do không lấy TT của ${r.name}`}
          list="reasons"
          maxLength={120}
          disabled={!editable || !(nb > 0)}
          placeholder={nb > 0 ? 'Chọn hoặc nhập lý do' : ''}
          value={d.reason}
          onChange={(e) => onChange(r.employeeId, 'reason', e.target.value)}
          onKeyDown={(e) => onKey(e, idx, 6)}
          onFocus={onFocus}
          onBlur={onBlur}
          className={cn('h-8 w-full rounded border bg-surface px-2 disabled:border-transparent disabled:bg-transparent', nb > 0 && !d.reason.trim() && 'border-warn')}
        />
      </td>
      <td className={cn('num px-2 text-right font-semibold', statusText[r.dayStatus])}>{P(r.dayPct)}</td>
      <td className="px-2">
        {!r.entered ? (
          <Badge tone="warn">Chưa nhập</Badge>
        ) : r.dayStatus === 'ok' ? (
          <Badge tone="ok">Đạt</Badge>
        ) : r.dayStatus === 'none' ? (
          <Badge tone="none">Không có bill</Badge>
        ) : (
          <Badge tone={tone(r.dayStatus)}>Chưa đạt · cần thêm {r.dayNeed} TT</Badge>
        )}
        {(r.anomalies.length > 0 || r.legacyFlags) && (
          <div className="mt-0.5 flex items-start gap-1 text-xs text-warn" title={r.anomalies.join('\n')}>
            <AlertTriangle className="mt-0.5 size-3 shrink-0" />
            <span className="line-clamp-1">{r.anomalies[0] ?? 'Dữ liệu cũ: bill BH lớn hơn số bill'}</span>
          </div>
        )}
        {st?.state === 'error' && <div className="text-xs text-bad">{st.error}</div>}
      </td>
      <td className="pr-2"><RowIcon st={st} /></td>
    </tr>
  );
}

function RowIcon({ st }: { st?: RowState }) {
  switch (st?.state) {
    case 'dirty':
      return <CircleDashed className="size-4 text-muted" aria-label="Chờ lưu" />;
    case 'saving':
      return <Loader2 className="size-4 animate-spin text-muted" aria-label="Đang lưu" />;
    case 'saved':
      return <CheckCircle2 className="size-4 text-ok" aria-label="Đã lưu" />;
    case 'error':
      return <XCircle className="size-4 text-bad" aria-label={`Lỗi: ${st.error}`} />;
    default:
      return null;
  }
}

function SaveIndicator({ saving, errors, lastSaved }: { saving: number; errors: number; lastSaved: Date | null }) {
  if (errors) return <Badge tone="bad"><XCircle className="size-3" />{errors} dòng chưa lưu được</Badge>;
  if (saving) return <Badge tone="none"><Loader2 className="size-3 animate-spin" />Đang lưu…</Badge>;
  if (lastSaved)
    return <Badge tone="ok"><CheckCircle2 className="size-3" />Đã lưu lúc {lastSaved.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</Badge>;
  return <span className="text-xs text-muted">Tự động lưu</span>;
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-sm font-medium">{value}</span>
    </div>
  );
}

export function Stat({ label, value, sub, className }: { label: string; value: React.ReactNode; sub?: string; className?: string }) {
  return (
    <Card className="px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={cn('num mt-0.5 whitespace-nowrap font-semibold', String(value).length > 9 ? 'text-xl' : 'text-2xl', className)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </Card>
  );
}

function CloseDialog({ sheet, unsaved, onCancel, onConfirm }: { sheet: DaySheet; unsaved: number; onCancel: () => void; onConfirm: () => void }) {
  const anomalies = sheet.rows.filter((r) => r.anomalies.length).map((r) => `${r.name}: ${r.anomalies.join('; ')}`);
  const [busy, setBusy] = React.useState(false);
  const items: [string, string[], 'warn' | 'bad'][] = [
    ['Chưa nhập số liệu', sheet.missing, 'bad'],
    ['Chưa đạt Target hôm nay', sheet.below, 'warn'],
    ['Có bill BH không TT nhưng chưa ghi lý do', sheet.noReason, 'warn'],
    ['Dữ liệu bất thường', anomalies, 'warn'],
  ];
  const clean = items.every(([, l]) => l.length === 0);
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent title={`Kết ca ngày ${fmtDate(sheet.date)}?`} description="Sau khi kết ca, số liệu bị khóa. Chỉ quản lý mới mở lại được." className="w-[600px]">
        <div className="flex flex-col gap-3 text-sm">
          {unsaved > 0 && <p className="rounded-md bg-bad-soft px-3 py-2 text-bad">Còn {unsaved} mục chưa lưu xong. Hệ thống sẽ lưu trước khi kết ca.</p>}
          {clean && <p className="rounded-md bg-ok-soft px-3 py-2 text-ok">Tất cả nhân viên đã nhập và không có cảnh báo.</p>}
          {items.filter(([, l]) => l.length).map(([title, list, t]) => (
            <div key={title} className={cn('rounded-md px-3 py-2', t === 'bad' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')}>
              <b>{title} ({list.length})</b>
              <ul className="mt-1 list-disc pl-5">{list.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          ))}
          <div className="grid grid-cols-3 gap-2 rounded-md bg-surface-2 p-3">
            <span>Tổng bill: <b className="num">{sheet.day?.totBill ?? 0}</b></span>
            <span>Tổng TT: <b className="num">{sheet.day?.totTt ?? 0}</b></span>
            <span>Tỷ lệ TT: <b className="num">{P(sheet.day?.totPct)}</b></span>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel}>Quay lại nhập tiếp</Button>
            <Button disabled={busy} onClick={async () => { setBusy(true); await onConfirm(); setBusy(false); }}>
              <Lock />Xác nhận kết ca
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ReopenDialog({ date, onClose, onDone }: { date: string; onClose: () => void; onDone: () => void }) {
  const run = useRun();
  const [reason, setReason] = React.useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Mở lại ca ngày ${fmtDate(date)}`} description="Ghi lý do để lưu vào nhật ký ca.">
        <div className="flex flex-col gap-3">
          <Input autoFocus placeholder="Lý do mở lại ca" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Hủy</Button>
            <Button disabled={!reason.trim()} onClick={async () => (await run(() => api.shiftReopen(date, reason), 'Đã mở lại ca.')) && onDone()}>
              Mở lại ca
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
