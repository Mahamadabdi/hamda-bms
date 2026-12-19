import { can, type Cap } from '@shared/permissions';
import { BookUser, Clock, LayoutDashboard, LogOut, MoreHorizontal, Package, RefreshCw, Settings, ShoppingCart, Users, Wallet, Wifi, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useApp } from '@/context/AppState';
import { useI18n } from '@/i18n/useI18n';
import type { MsgKey } from '@/i18n/messages';
import { cn } from '@/lib/cn';

const LINKS: { to: string; key: MsgKey; icon: typeof ShoppingCart; cap: Cap }[] = [
  { to: '/dashboard', key: 'nav.dashboard', icon: LayoutDashboard, cap: 'sell' },
  { to: '/pos', key: 'nav.pos', icon: ShoppingCart, cap: 'sell' },
  { to: '/inventory', key: 'nav.inventory', icon: Package, cap: 'inventory' },
  { to: '/ledger', key: 'nav.ledger', icon: BookUser, cap: 'ledger' },
  { to: '/shifts', key: 'nav.shifts', icon: Clock, cap: 'shifts' },
  { to: '/expenses', key: 'nav.expenses', icon: Wallet, cap: 'expenses' },
  { to: '/staff', key: 'nav.staff', icon: Users, cap: 'staff' },
  { to: '/settings', key: 'nav.settings', icon: Settings, cap: 'sell' },
];

export function Layout() {
  const { user, online, pending, failed, syncing, logout, sync, toasts } = useApp();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [more, setMore] = useState(false);
  if (!user) return null;
  const links = LINKS.filter((link) => {
    if (link.to === '/dashboard' && user.role === 'CASHIER') return false;
    if (link.to === '/settings') return true;
    return can(user.role, link.cap);
  });
  const mobile = links.filter((link) => ['/dashboard', '/pos', '/inventory', '/ledger', '/shifts'].includes(link.to)).slice(0, 4);
  const overflow = links.filter((link) => !mobile.includes(link));

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-pine px-4 py-3 text-white">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 font-bold">H</div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">Hamda BMS</div>
          <div className="truncate text-xs text-emerald-100">
            {user.full_name} · {t(`role.${user.role}`)}
          </div>
        </div>
        <div className="flex items-center gap-1 text-xs">
          {online ? <Wifi size={16} /> : <WifiOff size={16} />}
          <span>{online ? t('common.online') : t('common.offline')}</span>
        </div>
        <button
          className="relative grid h-10 w-10 place-items-center rounded-full bg-white/10"
          onClick={() => void sync().catch(() => undefined)}
          aria-label={t('settings.syncNow')}
        >
          <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />
          {pending + failed > 0 ? <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[10px] font-bold text-ink">{pending + failed}</span> : null}
        </button>
        <button className="hidden h-10 items-center gap-1 rounded-full bg-white/10 px-3 text-sm sm:flex" onClick={() => { logout(); navigate('/login'); }}>
          <LogOut size={16} /> {t('auth.logout')}
        </button>
      </header>
      {!online ? <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">{t('auth.offlineHint')}</div> : null}
      <div className="mx-auto grid max-w-6xl md:grid-cols-[220px_1fr]">
        <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] flex-col gap-1 border-r border-line p-3 md:flex">
          {links.map((link) => (
            <NavLink key={link.to} to={link.to} className={({ isActive }) => cn('flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-medium', isActive ? 'bg-mint text-pine' : 'text-ink hover:bg-white')}>
              <link.icon size={18} /> {t(link.key)}
            </NavLink>
          ))}
        </aside>
        <main className="px-4 py-4 pb-28 md:pb-8">
          <Outlet />
        </main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white md:hidden">
        {mobile.map((link) => (
          <NavLink key={link.to} to={link.to} className={({ isActive }) => cn('flex flex-col items-center gap-1 py-2 text-[11px]', isActive ? 'text-leaf' : 'text-stone-500')}>
            <link.icon size={18} />
            {t(link.key)}
          </NavLink>
        ))}
        <button className="flex flex-col items-center gap-1 py-2 text-[11px] text-stone-500" onClick={() => setMore(true)}>
          <MoreHorizontal size={18} />
          {t('nav.more')}
        </button>
      </nav>
      {more ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <button className="absolute inset-0 bg-ink/40" onClick={() => setMore(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-paper p-4">
            {overflow.map((link) => (
              <button key={link.to} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-white" onClick={() => { setMore(false); navigate(link.to); }}>
                <link.icon size={18} /> {t(link.key)}
              </button>
            ))}
            <button className="mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-red-700" onClick={() => { logout(); navigate('/login'); }}>
              <LogOut size={18} /> {t('auth.logout')}
            </button>
          </div>
        </div>
      ) : null}
      <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex flex-col items-center gap-2 p-3">
        {toasts.map((item) => (
          <div key={item.id} className={cn('pointer-events-auto rounded-full px-4 py-2 text-sm shadow-card', item.tone === 'err' ? 'bg-red-700 text-white' : item.tone === 'warn' ? 'bg-amber-200 text-amber-950' : 'bg-pine text-white')}>
            {item.message}
          </div>
        ))}
      </div>
    </div>
  );
}
