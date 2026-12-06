import * as React from 'react';
import { api, errText, type AppInfo, type Manager, type ManagerInfo } from '@/lib/api';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { todayKey } from '@/lib/format';

export type Page = 'dashboard' | 'entry' | 'table' | 'shifts' | 'employees' | 'reports' | 'backup' | 'settings';
type Tone = 'ok' | 'warn' | 'bad';

interface Ctx {
  info: AppInfo;
  refreshInfo: () => Promise<void>;
  manager: Manager | null;
  /** Mở hộp nhập PIN nếu chưa mở khóa; trả về true khi đã có quyền quản lý. */
  requireManager: () => Promise<boolean>;
  lockManager: () => Promise<void>;
  operator: string;
  setOperator: (name: string) => void;
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
  toast: (text: string, tone?: Tone) => void;
  page: Page;
  workDate: string;
  go: (page: Page, opts?: { date?: string }) => void;
  setWorkDate: (d: string) => void;
  /** Số dòng chưa lưu được ở màn Nhập số liệu (dùng cho cảnh báo Dashboard). */
  unsaved: number;
  setUnsaved: (n: number) => void;
  dataVersion: number;
  bump: () => void;
}

const AppContext = React.createContext<Ctx | null>(null);
export const useApp = () => {
  const c = React.useContext(AppContext);
  if (!c) throw new Error('AppContext');
  return c;
};

/** Gọi backend, báo lỗi bằng toast. Trả về undefined khi lỗi. */
export function useRun() {
  const { toast } = useApp();
  return React.useCallback(
    async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
      try {
        const r = await fn();
        if (ok) toast(ok, 'ok');
        return r;
      } catch (e) {
        toast(errText(e), 'bad');
        return undefined;
      }
    },
    [toast],
  );
}

export function AppProvider({ info: initial, children }: { info: AppInfo; children: React.ReactNode }) {
  const [info, setInfo] = React.useState(initial);
  const [manager, setManager] = React.useState<Manager | null>(null);
  const [operator, setOp] = React.useState(() => localStorage.getItem('operator') ?? '');
  const [theme, setThemeState] = React.useState<'light' | 'dark'>(() => (localStorage.getItem('theme') as 'dark') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [toasts, setToasts] = React.useState<{ id: number; text: string; tone: Tone }[]>([]);
  const [page, setPage] = React.useState<Page>('dashboard');
  const [workDate, setWorkDate] = React.useState(todayKey());
  const [unsaved, setUnsaved] = React.useState(0);
  const [dataVersion, setDataVersion] = React.useState(0);
  const [gate, setGate] = React.useState<{ resolve: (ok: boolean) => void } | null>(null);

  React.useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toast = React.useCallback((text: string, tone: Tone = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'bad' ? 8000 : 3500);
  }, []);

  const requireManager = React.useCallback(async () => {
    const s = await api.managerSession().catch(() => null);
    if (s) {
      setManager(s);
      return true;
    }
    setManager(null);
    return new Promise<boolean>((resolve) => setGate({ resolve }));
  }, []);

  // Phiên quản lý hết hạn ở backend sau 15 phút: đồng bộ lại định kỳ.
  React.useEffect(() => {
    const t = setInterval(() => api.managerSession().then(setManager).catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, []);

  const ctx: Ctx = {
    info,
    refreshInfo: async () => setInfo(await api.appInfo()),
    manager,
    requireManager,
    lockManager: async () => {
      await api.managerLock();
      setManager(null);
    },
    operator,
    setOperator: (n) => {
      setOp(n);
      localStorage.setItem('operator', n);
    },
    theme,
    setTheme: setThemeState,
    toast,
    page,
    workDate,
    go: (p, o) => {
      if (o?.date) setWorkDate(o.date);
      setPage(p);
    },
    setWorkDate,
    unsaved,
    setUnsaved,
    dataVersion,
    bump: () => setDataVersion((v) => v + 1),
  };

  return (
    <AppContext.Provider value={ctx}>
      {children}
      <PinDialog
        open={!!gate}
        onDone={(m) => {
          if (m) setManager(m);
          gate?.resolve(!!m);
          setGate(null);
        }}
      />
      <div className="no-print fixed right-4 bottom-4 z-[60] flex w-[380px] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'bad' ? 'alert' : 'status'}
            className={cn(
              'rounded-md border px-3 py-2 text-sm shadow-lg',
              t.tone === 'ok' && 'border-ok/30 bg-ok-soft text-ok',
              t.tone === 'warn' && 'border-warn/30 bg-warn-soft text-warn',
              t.tone === 'bad' && 'border-bad/30 bg-bad-soft text-bad',
            )}
          >
            {t.text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

function PinDialog({ open, onDone }: { open: boolean; onDone: (m: Manager | null) => void }) {
  const [list, setList] = React.useState<ManagerInfo[]>([]);
  const [id, setId] = React.useState<number>(0);
  const [pin, setPin] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setPin('');
    setError('');
    api.managerList().then((l) => {
      const act = l.filter((m) => m.active);
      setList(act);
      setId(act[0]?.id ?? 0);
    });
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onDone(await api.managerUnlock(id, pin));
    } catch (err) {
      setError(errText(err));
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onDone(null)}>
      <DialogContent title="Xác nhận quyền quản lý" description="Thao tác này cần mã PIN của quản lý. Quyền tự khóa sau 15 phút không dùng." className="w-[400px]">
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Field label="Quản lý">
            <Select value={id} onChange={(e) => setId(Number(e.target.value))}>
              {list.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Mã PIN">
            <Input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
          </Field>
          {error && <p className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onDone(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={busy || !pin || !id}>
              Xác nhận
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
