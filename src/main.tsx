import * as React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { api, errText, type AppInfo } from '@/lib/api';
import { AppProvider } from '@/app';
import { Shell } from '@/shell';
import { FirstRun } from '@/pages/first-run';

function Root() {
  const [info, setInfo] = React.useState<AppInfo | null>(null);
  const [error, setError] = React.useState('');
  const load = React.useCallback(() => api.appInfo().then(setInfo, (e) => setError(errText(e))), []);
  React.useEffect(() => {
    if (localStorage.getItem('theme') === 'dark') document.documentElement.classList.add('dark');
    load();
  }, [load]);

  if (error) return <p className="p-8 text-bad">Không đọc được dữ liệu: {error}</p>;
  if (!info) return <p className="p-8 text-muted">Đang mở dữ liệu…</p>;
  if (!info.hasManager) return <FirstRun onDone={load} />;
  return (
    <AppProvider info={info}>
      <Shell />
    </AppProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
