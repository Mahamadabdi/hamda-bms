import { isAppError } from '@shared/errors';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Button, Empty, Field, Money, Select } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { saveExpense } from '@/db/repository';
import { useI18n } from '@/i18n/useI18n';
import { formatWhen } from '@/lib/format';

const CATEGORIES = ['Rent', 'Transport', 'Utilities', 'Supplies', 'Wages', 'Other'];

export function ExpensesPage() {
  const { user, toast } = useApp();
  const { t, err, lang } = useI18n();
  const expenses = useLiveQuery(() => db.expenses.orderBy('created_at').reverse().toArray(), []) ?? [];
  const [category, setCategory] = useState('Transport');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [fromDrawer, setFromDrawer] = useState(false);

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <form
        className="rounded-3xl border border-line bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!user) return;
          void saveExpense({ category, amount_etb: Number(amount), note, from_drawer: fromDrawer }, user)
            .then(() => {
              toast(t('exp.saved'));
              setAmount('');
              setNote('');
            })
            .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
        }}
      >
        <h1 className="mb-3 text-2xl font-semibold">{t('exp.new')}</h1>
        <div className="grid gap-3">
          <Select label={t('common.category')} value={category} onChange={(event) => setCategory(event.target.value)}>
            {CATEGORIES.map((item) => <option key={item}>{item}</option>)}
          </Select>
          <Field label={t('common.amount')} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          <Field label={t('common.note')} value={note} onChange={(event) => setNote(event.target.value)} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fromDrawer} onChange={(event) => setFromDrawer(event.target.checked)} /> {t('exp.fromDrawer')}</label>
          <Button type="submit">{t('common.save')}</Button>
        </div>
      </form>
      <section>
        <h2 className="mb-3 text-xl font-semibold">{t('exp.title')}</h2>
        {expenses.length === 0 ? <Empty text={t('common.noData')} /> : null}
        <div className="space-y-2">
          {expenses.map((expense) => (
            <article key={expense.id} className="flex items-center justify-between rounded-2xl border border-line bg-white px-3 py-3">
              <div>
                <div className="font-medium">{expense.category}</div>
                <div className="text-xs text-stone-500">{formatWhen(expense.created_at, lang)} {expense.note}</div>
              </div>
              <Money value={expense.amount_etb} className="font-semibold" />
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
