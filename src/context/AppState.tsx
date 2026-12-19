import { AppError, isAppError } from '@shared/errors';
import { uid } from '@shared/money';
import type { User } from '@shared/types';
import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { db } from '@/db/dexieDb';
import { ensureSeed } from '@/db/repository';
import { syncNow } from '@/db/syncEngine';
import { sha256 } from '@/lib/hash';
import type { Lang } from '@/i18n/messages';

export interface Toast {
  id: string;
  message: string;
  tone: 'ok' | 'err' | 'warn';
}

interface AppContextValue {
  ready: boolean;
  user: User | null;
  lang: Lang;
  online: boolean;
  syncing: boolean;
  pending: number;
  failed: number;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  storeKind: 'file' | 'postgres' | null;
  toasts: Toast[];
  setLang: (lang: Lang) => void;
  login: (username: string, pin: string) => Promise<void>;
  logout: () => void;
  sync: () => Promise<void>;
  toast: (message: string, tone?: Toast['tone']) => void;
  refreshUser: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function storedLang(): Lang {
  const value = localStorage.getItem('bms_lang');
  return value === 'so' || value === 'am' || value === 'en' ? value : 'en';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [lang, setLangState] = useState<Lang>(storedLang);
  const [online, setOnline] = useState(navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [storeKind, setStoreKind] = useState<'file' | 'postgres' | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const pending = useLiveQuery(() => db.sync_queue.where('status').equals('PENDING').count(), []) ?? 0;
  const failed = useLiveQuery(() => db.sync_queue.where('status').equals('ERROR').count(), []) ?? 0;

  const toast = useCallback((message: string, tone: Toast['tone'] = 'ok') => {
    const id = uid();
    setToasts((list) => [...list.slice(-3), { id, message, tone }]);
    window.setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), 3400);
  }, []);

  const setLang = useCallback((next: Lang) => {
    localStorage.setItem('bms_lang', next);
    setLangState(next);
  }, []);

  const refreshUser = useCallback(async () => {
    const id = localStorage.getItem('bms_user');
    if (!id) return;
    const row = await db.users.get(id);
    if (row?.active) setUser(row);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === 'am' ? 'am' : lang === 'so' ? 'so' : 'en';
  }, [lang]);

  useEffect(() => {
    let stop = false;
    ensureSeed()
      .then(async () => {
        const id = localStorage.getItem('bms_user');
        if (id) {
          const row = await db.users.get(id);
          if (row?.active && !stop) setUser(row);
        }
      })
      .catch((error) => {
        console.error('Seed failed', error);
        if (!stop) toast('Could not load shop data. Refresh and try again.', 'err');
      })
      .finally(() => {
        if (!stop) setReady(true);
      });
    return () => {
      stop = true;
    };
  }, [toast]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    if (!online) return;
    fetch('/api/health')
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { store?: 'file' | 'postgres' } | null) => setStoreKind(body?.store ?? null))
      .catch(() => setStoreKind(null));
  }, [online]);

  const runSync = useCallback(async () => {
    const token = localStorage.getItem('bms_token');
    if (!token) throw new AppError('AUTH');
    setSyncing(true);
    try {
      const result = await syncNow(token);
      setLastSyncAt(new Date().toISOString());
      setLastSyncError(result.failed ? 'SERVER' : null);
      const id = localStorage.getItem('bms_user');
      if (id) {
        const row = await db.users.get(id);
        if (row) setUser(row);
      }
    } catch (error) {
      const code = isAppError(error) ? error.code : 'NETWORK';
      setLastSyncError(code);
      if (code === 'AUTH') localStorage.removeItem('bms_token');
      throw error;
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    const tick = () => {
      if (!localStorage.getItem('bms_token') || !navigator.onLine) return;
      void runSync().catch(() => undefined);
    };
    tick();
    const id = window.setInterval(tick, 20000);
    window.addEventListener('online', tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', tick);
    };
  }, [user, runSync]);

  const login = useCallback(async (username: string, pin: string) => {
    const hash = await sha256(pin);
    const row = await db.users.where('username').equals(username.trim().toLowerCase()).first();
    if (!row || !row.active || row.pin_hash !== hash) throw new AppError('PIN');
    localStorage.setItem('bms_user', row.id);
    setUser(row);
    if (!navigator.onLine) return;
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: row.username, pin }),
      });
      if (!response.ok) return;
      const body = (await response.json()) as { token: string };
      localStorage.setItem('bms_token', body.token);
    } catch {
      /* local login still stands */
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('bms_user');
    localStorage.removeItem('bms_token');
    setUser(null);
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      user,
      lang,
      online,
      syncing,
      pending,
      failed,
      lastSyncAt,
      lastSyncError,
      storeKind,
      toasts,
      setLang,
      login,
      logout,
      sync: async () => {
        await runSync();
      },
      toast,
      refreshUser,
    }),
    [ready, user, lang, online, syncing, pending, failed, lastSyncAt, lastSyncError, storeKind, toasts, setLang, login, logout, runSync, toast, refreshUser],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp outside provider');
  return ctx;
}
