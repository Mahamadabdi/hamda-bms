import { isAppError } from '@shared/errors';
import { expectedTenders, varianceOf } from '@shared/shiftMath';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Button, Empty, Field, Money } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { closeShift, openShift } from '@/db/repository';
import { useI18n } from '@/i18n/useI18n';
import { formatWhen } from '@/lib/format';

export function ShiftZReport() {
  const { user, toast } = useApp();
  const { t, err, lang } = useI18n();
  const shifts = useLiveQuery(() => db.shifts.toArray(), []) ?? [];
  const sales = useLiveQuery(() => db.sales.toArray(), []) ?? [];
  const movements = useLiveQuery(() => db.movements.toArray(), []) ?? [];
  const reports = useLiveQuery(() => db.z_reports.toArray(), []) ?? [];
  const users = useLiveQuery(() => db.users.toArray(), []) ?? [];
  const [floatCash, setFloatCash] = useState('0');
  const [countedCash, setCountedCash] = useState('');
  const [countedMobile, setCountedMobile] = useState('');
  const [note, setNote] = useState('');
  if (!user) return null;
  const mine = user.role === 'CASHIER' ? shifts.filter((shift) => shift.cashier_id === user.id) : shifts;
  const open = mine.find((shift) => shift.status === 'OPEN' && shift.cashier_id === user.id);
  const shiftSales = open ? sales.filter((sale) => sale.shift_id === open.id) : [];
  const shiftMoves = open ? movements.filter((move) => move.shift_id === open.id) : [];
  const expected = open ? expectedTenders(shiftSales, shiftMoves, open.opening_float_etb) : { cash: 0, mobile: 0 };
  const preview = varianceOf(expected.cash, Number(countedCash) || 0, expected.mobile, Number(countedMobile) || 0);
  const history = reports
    .filter((report) => user.role !== 'CASHIER' || report.cashier_id === user.id)
    .sort((a, b) => b.closed_at.localeCompare(a.closed_at));

  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold">{t('shift.title')}</h1>
      {!open ? (
        <form
          className="mb-6 max-w-md rounded-2xl border border-line bg-white p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void openShift(Number(floatCash) || 0, user).then(() => toast(t('shift.opened'))).catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <p className="mb-3 text-sm text-stone-600">{t('shift.none')}</p>
          <Field label={t('shift.float')} inputMode="decimal" value={floatCash} onChange={(event) => setFloatCash(event.target.value)} />
          <Button className="mt-3" type="submit">{t('shift.open')}</Button>
        </form>
      ) : (
        <form
          className="mb-6 rounded-2xl border border-line bg-white p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void closeShift({ shift_id: open.id, counted_cash_etb: Number(countedCash) || 0, counted_mobile_money_etb: Number(countedMobile) || 0, note }, user)
              .then(() => {
                toast(t('shift.closed'));
                setCountedCash('');
                setCountedMobile('');
                setNote('');
              })
              .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <div className="mb-3 text-sm text-leaf">{t('shift.live')} · {formatWhen(open.opened_at, lang)}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-sand p-3 text-sm"><div>{t('shift.expectedCash')}</div><Money value={expected.cash} className="text-lg font-semibold" /></div>
            <div className="rounded-xl bg-sand p-3 text-sm"><div>{t('shift.expectedMobile')}</div><Money value={expected.mobile} className="text-lg font-semibold" /></div>
            <Field label={t('shift.countedCash')} inputMode="decimal" value={countedCash} onChange={(event) => setCountedCash(event.target.value)} />
            <Field label={t('shift.countedMobile')} inputMode="decimal" value={countedMobile} onChange={(event) => setCountedMobile(event.target.value)} />
          </div>
          <div className="mt-3 text-sm">
            {t('shift.variance')}: <Money value={preview} /> · {preview === 0 ? t('shift.balanced') : preview < 0 ? t('shift.short') : t('shift.over')}
          </div>
          <div className="mt-3"><Field label={t('common.note')} value={note} onChange={(event) => setNote(event.target.value)} /></div>
          <Button className="mt-3" type="submit">{t('shift.close')}</Button>
          <h2 className="mb-2 mt-6 font-semibold">{t('shift.receipts')}</h2>
          {shiftSales.length === 0 ? <Empty text={t('common.noData')} /> : null}
          <div className="space-y-2">
            {shiftSales.map((sale) => (
              <div key={sale.id} className="flex justify-between text-sm">
                <span>{sale.receipt_number}</span>
                <Money value={sale.total_etb} />
              </div>
            ))}
          </div>
        </form>
      )}
      <h2 className="mb-2 font-semibold">{t('shift.history')}</h2>
      {history.length === 0 ? <Empty text={t('common.noData')} /> : null}
      <div className="space-y-2">
        {history.map((report) => {
          const cashier = users.find((row) => row.id === report.cashier_id);
          return (
            <article key={report.id} className="rounded-2xl border border-line bg-white p-3 text-sm">
              <div className="flex justify-between font-medium">
                <span>{cashier?.full_name} · {formatWhen(report.closed_at, lang)}</span>
                <Money value={report.variance_etb} />
              </div>
              <div className="mt-1 text-stone-600">
                {t('shift.expectedCash')} <Money value={report.expected_cash_etb} /> / {t('shift.countedCash')} <Money value={report.counted_cash_etb} />
              </div>
              <div className="text-stone-600">
                {t('shift.expectedMobile')} <Money value={report.expected_mobile_money_etb} /> / {t('shift.countedMobile')} <Money value={report.counted_mobile_money_etb} />
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
