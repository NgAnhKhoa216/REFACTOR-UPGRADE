import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { Status } from '@/lib/api';

// Màu theo vai trò (CSS var), đổi theo giao diện sáng/tối.
export const SOURCE_COLORS = { crm: 'var(--crm)', zalo: 'var(--zalo)', qr: 'var(--qr)', legacy: 'var(--legacy)' };
export const SOURCE_LABELS = { crm: 'App CRM', zalo: 'Zalo', qr: 'QR', legacy: 'Chưa phân loại (cũ)' };
const STATUS_FILL: Record<Status, string> = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', none: 'var(--border)' };

const axis = { stroke: 'var(--muted)', fontSize: 11, tickLine: false, axisLine: false } as const;
const grid = <CartesianGrid stroke="var(--border-soft)" vertical={false} />;
const tip = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6, fontSize: 12, color: 'var(--foreground)' },
  labelStyle: { color: 'var(--foreground)', fontWeight: 600 },
  itemStyle: { color: 'var(--foreground)' },
  cursor: { fill: 'var(--surface-2)' },
};
const pct = (v: unknown) => (v == null ? '–' : `${v}%`);

export function Empty({ h = 220 }: { h?: number }) {
  return <div className="flex items-center justify-center text-sm text-muted" style={{ height: h }}>Chưa có số liệu trong khoảng này.</div>;
}

/** Tỷ lệ theo ngày, có đường Target. */
export function PctLine({ data, target, label, h = 240 }: { data: { x: string; pct: number | null }[]; target: number; label: string; h?: number }) {
  if (!data.some((d) => d.pct != null)) return <Empty h={h} />;
  return (
    <ResponsiveContainer width="100%" height={h}>
      <LineChart data={data} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
        {grid}
        <XAxis dataKey="x" {...axis} />
        <YAxis {...axis} tickFormatter={pct} width={44} />
        <Tooltip {...tip} cursor={{ stroke: 'var(--muted)' }} formatter={(v) => [pct(v), label]} />
        <ReferenceLine y={target} stroke="var(--foreground)" strokeDasharray="5 4" label={{ value: `Target ${target}%`, position: 'insideTopRight', fill: 'var(--muted)', fontSize: 11 }} />
        <Line type="monotone" dataKey="pct" name={label} stroke="var(--accent)" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function CountBars({ data, label, h = 240 }: { data: { x: string; v: number }[]; label: string; h?: number }) {
  if (!data.length) return <Empty h={h} />;
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
        {grid}
        <XAxis dataKey="x" {...axis} />
        <YAxis {...axis} width={40} allowDecimals={false} />
        <Tooltip {...tip} formatter={(v) => [v, label]} />
        <Bar dataKey="v" name={label} fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  );
}

type SrcRow = { x: string; crm: number; zalo: number; qr: number; legacy: number };

/** Đánh giá theo ngày, xếp chồng theo nguồn. */
export function SourceStack({ data, h = 260 }: { data: SrcRow[]; h?: number }) {
  if (!data.some((d) => d.crm + d.zalo + d.qr + d.legacy > 0)) return <Empty h={h} />;
  const hasLegacy = data.some((d) => d.legacy > 0);
  const keys = (['crm', 'zalo', 'qr', 'legacy'] as const).filter((k) => k !== 'legacy' || hasLegacy);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
        {grid}
        <XAxis dataKey="x" {...axis} />
        <YAxis {...axis} width={40} allowDecimals={false} />
        <Tooltip {...tip} />
        <Legend wrapperStyle={{ fontSize: 12, color: 'var(--foreground)' }} />
        {keys.map((k, i) => (
          <Bar key={k} dataKey={k} name={SOURCE_LABELS[k]} stackId="s" fill={SOURCE_COLORS[k]} stroke="var(--surface)" strokeWidth={1}
            radius={i === keys.length - 1 ? [4, 4, 0, 0] : undefined} maxBarSize={36} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** So sánh tổng các nguồn (thanh ngang, có nhãn số). */
export function SourceCompare({ totals, h = 200 }: { totals: Record<'crm' | 'zalo' | 'qr' | 'legacy', number>; h?: number }) {
  const rows = (['crm', 'zalo', 'qr', 'legacy'] as const)
    .filter((k) => k !== 'legacy' || totals.legacy > 0)
    .map((k) => ({ k, name: SOURCE_LABELS[k], v: totals[k] }));
  if (!rows.some((r) => r.v > 0)) return <Empty h={h} />;
  const sum = rows.reduce((a, r) => a + r.v, 0);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 64, left: 8, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" {...axis} width={130} />
        <Tooltip {...tip} formatter={(v) => [`${v} (${sum ? Math.round((Number(v) * 100) / sum) : 0}%)`, 'Đánh giá']} />
        <Bar dataKey="v" radius={[0, 4, 4, 0]} maxBarSize={28}
          label={{ position: 'right', fill: 'var(--foreground)', fontSize: 12, formatter: (v: unknown) => `${v}` }}>
          {rows.map((r) => <Cell key={r.k} fill={SOURCE_COLORS[r.k]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Tỷ lệ TT từng nhân viên; màu theo trạng thái (kèm nhãn trong tooltip và bảng xếp hạng). */
export function EmployeeBars({ data, h }: { data: { name: string; pct: number | null; target: number; status: Status }[]; h?: number }) {
  if (!data.some((d) => d.pct != null)) return <Empty h={h ?? 220} />;
  const height = h ?? Math.max(220, data.length * 30 + 30);
  const label: Record<Status, string> = { ok: 'Đạt', warn: 'Thiếu ≤ 10 điểm', bad: 'Thiếu > 10 điểm', none: 'Chưa có bill' };
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 48, left: 8, bottom: 0 }}>
        <CartesianGrid stroke="var(--border-soft)" horizontal={false} />
        <XAxis type="number" {...axis} tickFormatter={pct} />
        <YAxis type="category" dataKey="name" {...axis} width={110} />
        <Tooltip {...tip} formatter={(v, _n, p) => [`${pct(v)} · Target ${p.payload.target}% · ${label[p.payload.status as Status]}`, 'Tỷ lệ TT']} />
        <Bar dataKey="pct" radius={[0, 4, 4, 0]} maxBarSize={20} label={{ position: 'right', fill: 'var(--foreground)', fontSize: 11, formatter: pct }}>
          {data.map((d) => <Cell key={d.name} fill={STATUS_FILL[d.status]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Tiến độ Target: tỷ lệ lũy kế từ đầu kỳ tới từng ngày, so với Target. */
export function ProgressLine({ data, target, h = 240 }: { data: { x: string; cum: number | null }[]; target: number; h?: number }) {
  if (!data.some((d) => d.cum != null)) return <Empty h={h} />;
  return (
    <ResponsiveContainer width="100%" height={h}>
      <LineChart data={data} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
        {grid}
        <XAxis dataKey="x" {...axis} />
        <YAxis {...axis} tickFormatter={pct} width={44} />
        <Tooltip {...tip} cursor={{ stroke: 'var(--muted)' }} formatter={(v) => [pct(v), 'Lũy kế']} />
        <ReferenceLine y={target} stroke="var(--foreground)" strokeDasharray="5 4" label={{ value: `Target ${target}%`, position: 'insideTopRight', fill: 'var(--muted)', fontSize: 11 }} />
        <Line type="monotone" dataKey="cum" name="Lũy kế" stroke="var(--accent)" strokeWidth={2} dot={false} activeDot={{ r: 5 }} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}
