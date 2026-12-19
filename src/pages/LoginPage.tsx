import { isAppError } from '@shared/errors';
import { DEMO_USERS } from '@shared/seed';
import type { User } from '@shared/types';
import { useLiveQuery } from 'dexie-react-hooks';
import { Delete } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { useI18n } from '@/i18n/useI18n';
import { sha256 } from '@/lib/hash';
import { cn } from '@/lib/cn';
import type { Lang } from '@/i18n/messages';

export function LoginPage() {
  const { ready, user, login, lang, setLang } = useApp();
  const { t, err } = useI18n();
  const navigate = useNavigate();
  const users = useLiveQuery(() => db.users.toArray(), []);
  const [picked, setPicked] = useState<User | null>(null);
  const [pin, setPin] = useState('');
  const [hints, setHints] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    if (user) navigate(user.role === 'CASHIER' ? '/pos' : '/dashboard', { replace: true });
  }, [user, navigate]);

  useEffect(() => {
    let stop = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const demo of DEMO_USERS) {
        const row = (users ?? []).find((item) => item.username === demo.username);
        if (row && row.pin_hash === (await sha256(demo.pin))) next[row.id] = demo.pin;
      }
      if (!stop) setHints(next);
    })();
    return () => {
      stop = true;
    };
  }, [users]);

  async function submit(nextPin = pin) {
    if (!picked || nextPin.length < 4) return;
    try {
      await login(picked.username, nextPin);
    } catch (reason) {
      setError(err(isAppError(reason) ? reason.code : 'PIN'));
      setPin('');
    }
  }

  function press(key: string) {
    setError('');
    if (key === 'del') {
      setPin((value) => value.slice(0, -1));
      return;
    }
    const next = (pin + key).slice(0, 8);
    setPin(next);
    const hint = picked ? hints[picked.id] : '';
    if (picked && hint && next.length === hint.length) void submit(next);
  }

  if (!ready) return <div className="grid min-h-screen place-items-center text-stone-500">{t('common.loading')}</div>;

  return (
    <div className="mx-auto grid min-h-screen max-w-5xl items-center gap-8 px-4 py-8 md:grid-cols-2">
      <div>
        <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-pine text-2xl font-bold text-white">H</div>
        <h1 className="text-4xl font-semibold">Hamda BMS</h1>
        <p className="mt-2 max-w-md text-stone-600">{t('app.tagline')}</p>
        <div className="mt-6 flex gap-2">
          {(['en', 'so', 'am'] as Lang[]).map((code) => (
            <button key={code} className={cn('h-10 rounded-full px-3 text-sm', lang === code ? 'bg-pine text-white' : 'bg-white')} onClick={() => setLang(code)}>
              {code === 'en' ? 'English' : code === 'so' ? 'Soomaali' : 'አማርኛ'}
            </button>
          ))}
        </div>
      </div>
      <div className="rounded-3xl border border-line bg-white p-4 shadow-card">
        <h2 className="text-xl font-semibold">{t('auth.welcome')}</h2>
        <p className="mb-4 text-sm text-stone-500">{t('auth.subtitle')}</p>
        <div className="grid gap-2">
          {(users ?? []).filter((row) => row.active).map((row) => (
            <button key={row.id} className={cn('rounded-2xl border px-3 py-3 text-left', picked?.id === row.id ? 'border-leaf bg-mint' : 'border-line')} onClick={() => { setPicked(row); setPin(''); setError(''); }}>
              <div className="font-semibold">{row.full_name}</div>
              <div className="text-xs text-stone-500">{t(`role.${row.role}`)} · {row.username}{hints[row.id] ? ` · ${t('auth.demo')} ${hints[row.id]}` : ''}</div>
            </button>
          ))}
          {ready && users && users.filter((row) => row.active).length === 0 ? (
            <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-950">
              No staff loaded yet. Pull down to refresh, or open this page again.
            </p>
          ) : null}
        </div>
        {picked ? (
          <div className="mt-4">
            <div className="mb-3 flex justify-center gap-2">
              {Array.from({ length: Math.max(4, pin.length) }).map((_, index) => <span key={index} className={cn('h-3 w-3 rounded-full', pin.length > index ? 'bg-pine' : 'bg-line')} />)}
            </div>
            {error ? <p className="mb-2 text-center text-sm text-red-700">{error}</p> : null}
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((key) =>
                key === '' ? <span key="gap" /> : (
                  <button key={key} className="grid h-14 place-items-center rounded-2xl bg-sand text-lg font-semibold" onClick={() => press(key)}>
                    {key === 'del' ? <Delete size={18} /> : key}
                  </button>
                ),
              )}
            </div>
            <button className="mt-3 h-12 w-full rounded-xl bg-leaf font-semibold text-white" onClick={() => void submit()}>{t('auth.login')}</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
