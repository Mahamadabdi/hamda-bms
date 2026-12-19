import { formatEtb } from '@shared/money';
import { can } from '@shared/permissions';
import { rangeStart, summarize, type RangePreset } from '@shared/reports';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Empty, Money, Stat } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { useI18n } from '@/i18n/useI18n';
import { cn } from '@/lib/cn';

function dayLabel(key: string, lang: string): string {
  const [year, month, day] = key.split('-').map(Number);
  const locale = lang === 'am' ? 'am-ET' : lang === 'so' ? 'so' : 'en-GB';
  return new Date(year, (month || 1) - 1, day || 1).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

export function DashboardPage() {
  const { user } = useApp();
  const { t, lang } = useI18n();
  const [preset, setPreset] = useState<RangePreset>('7');
  const sales = useLiveQuery(() => db.sales.toArray(), []) ?? [];
  const items = useLiveQuery(() => db.sale_items.toArray(), []) ?? [];
  const expenses = useLiveQuery(() => db.expenses.toArray(), []) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const parties = useLiveQuery(() => db.parties.toArray(), []) ?? [];
  const showProfit = user ? can(user.role, 'profit') : false;
  const showCost = user ? can(user.role, 'costs') : false;
  const summary = useMemo(
    () => summarize({ sales, items, expenses, products, parties, from: rangeStart(preset) }),
    [sales, items, expenses, products, parties, preset],
  );
  const maxPay = Math.max(1, ...summary.byMethod.map((row) => row.amount));

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{showProfit ? t('dash.title') : t('dash.daily')}</h1>
          {!showProfit ? <p className="text-sm text-stone-500">{t('dash.ownerHint')}</p> : null}
        </div>
        <div className="flex gap-2">
          {(['today', '7', '30'] as const).map((key) => (
            <button key={key} className={cn('h-10 rounded-full px-3 text-sm', preset === key ? 'bg-pine text-white' : 'bg-white')} onClick={() => setPreset(key)}>
              {t(key === 'today' ? 'common.today' : key === '7' ? 'common.days7' : 'common.days30')}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('dash.revenue')} value={<Money value={summary.revenue} />} />
        <Stat label={t('dash.salesCount')} value={summary.salesCount} hint={`${t('dash.avgTicket')} ETB ${formatEtb(summary.avgTicket)}`} />
        {showProfit ? <Stat label={t('dash.profit')} value={<Money value={summary.profit} />} /> : null}
        {showProfit ? <Stat label={t('dash.net')} value={<Money value={summary.net} />} hint={`${t('dash.expenses')} ETB ${formatEtb(summary.expenses)}`} /> : null}
        <Stat label={t('dash.creditOut')} value={<Money value={summary.creditOutstanding} />} />
        <Stat label={t('dash.supplierDebt')} value={<Money value={summary.supplierDebt} />} />
        {showCost ? <Stat label={t('inv.valueCost')} value={<Money value={summary.inventoryCost} />} /> : null}
        <Stat label={t('inv.valueRetail')} value={<Money value={summary.inventoryRetail} />} />
      </div>
      <section className="mt-4 rounded-3xl border border-line bg-white p-4 shadow-card">
        <h2 className="mb-2 font-semibold">{t('dash.trend')}</h2>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={summary.byDay.map((point) => ({ ...point, label: dayLabel(point.key, lang) }))}>
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} width={48} />
              <Tooltip formatter={(value) => `ETB ${formatEtb(Number(value))}`} />
              <Area dataKey="revenue" name={t('dash.revenue')} stroke="#1c7c4a" fill="#e7f6ee" />
              {showProfit ? <Area dataKey="profit" name={t('dash.profit')} stroke="#b6893a" fill="#f8f1de" /> : null}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="rounded-3xl border border-line bg-white p-4 shadow-card">
          <h2 className="mb-3 font-semibold">{t('dash.payments')}</h2>
          <div className="space-y-2">
            {summary.byMethod.filter((row) => row.amount > 0).map((row) => (
              <div key={row.key}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{t(row.key === 'cash' ? 'pay.CASH' : row.key === 'telebirr' ? 'pay.TELEBIRR' : row.key === 'ebirr' ? 'pay.EBIRR' : row.key === 'cbe_birr' ? 'pay.CBE_BIRR' : 'pay.CREDIT')}</span>
                  <Money value={row.amount} />
                </div>
                <div className="h-2 rounded-full bg-sand"><div className="h-2 rounded-full bg-leaf" style={{ width: `${(row.amount / maxPay) * 100}%` }} /></div>
              </div>
            ))}
            {summary.byMethod.every((row) => row.amount === 0) ? <Empty text={t('common.noData')} /> : null}
          </div>
        </section>
        <section className="rounded-3xl border border-line bg-white p-4 shadow-card">
          <h2 className="mb-3 font-semibold">{t('dash.topProducts')}</h2>
          {summary.topProducts.length === 0 ? <Empty text={t('common.noData')} /> : null}
          <div className="space-y-2">
            {summary.topProducts.map((row) => (
              <div key={row.product_id} className="flex items-center justify-between text-sm">
                <span>{row.name} · {row.qty}</span>
                <span className="text-right">
                  <Money value={row.revenue} />
                  {showProfit ? <span className="block text-xs text-stone-500"><Money value={row.profit} /></span> : null}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className="mt-4 rounded-3xl border border-line bg-white p-4 shadow-card">
        <h2 className="mb-3 font-semibold">{t('dash.lowStock')}</h2>
        {summary.lowStock.length === 0 ? <Empty text={t('common.noData')} /> : null}
        <div className="grid gap-2 sm:grid-cols-2">
          {summary.lowStock.map((product) => (
            <div key={product.id} className="flex justify-between rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
              <span>{product.name}</span>
              <span className="num">{product.stock_qty}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
