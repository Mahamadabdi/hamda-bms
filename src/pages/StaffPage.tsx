import { isAppError } from '@shared/errors';
import type { Role, User } from '@shared/types';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Button, Empty, Field, Money, Select } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { savePayroll, saveUser } from '@/db/repository';
import { useI18n } from '@/i18n/useI18n';
import { formatWhen } from '@/lib/format';

const empty = { id: '', username: '', full_name: '', role: 'CASHIER' as Role, pin: '', phone: '', active: true };

export function StaffPage() {
  const { user, toast, refreshUser } = useApp();
  const { t, err, lang } = useI18n();
  const staff = useLiveQuery(() => db.users.toArray(), []) ?? [];
  const payroll = useLiveQuery(() => db.payroll.toArray(), []) ?? [];
  const [form, setForm] = useState(empty);
  const [payUser, setPayUser] = useState('');
  const [period, setPeriod] = useState('');
  const [wage, setWage] = useState('');
  const [note, setNote] = useState('');

  function edit(row: User) {
    setForm({ id: row.id, username: row.username, full_name: row.full_name, role: row.role, pin: '', phone: row.phone, active: row.active });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-3xl border border-line bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-2xl font-semibold">{t('staff.title')}</h1>
          <Button variant="ghost" onClick={() => setForm(empty)}>{t('staff.new')}</Button>
        </div>
        <div className="mb-4 space-y-2">
          {staff.map((row) => (
            <button key={row.id} className="flex w-full items-center justify-between rounded-xl bg-sand px-3 py-2 text-left" onClick={() => edit(row)}>
              <span>{row.full_name}<span className="block text-xs text-stone-500">{row.username} · {t(`role.${row.role}`)}</span></span>
              <span className="text-xs">{row.active ? t('common.on') : t('common.off')}</span>
            </button>
          ))}
        </div>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!user) return;
            void saveUser({ ...form, id: form.id || undefined, active: form.active }, user)
              .then(async () => {
                toast(t('staff.saved'));
                await refreshUser();
                setForm(empty);
              })
              .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <Field label={t('common.name')} value={form.full_name} onChange={(event) => setForm({ ...form, full_name: event.target.value })} />
          <Field label={t('staff.username')} value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} />
          <Select label={t('common.role')} value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as Role })}>
            <option value="OWNER">{t('role.OWNER')}</option>
            <option value="MANAGER">{t('role.MANAGER')}</option>
            <option value="CASHIER">{t('role.CASHIER')}</option>
          </Select>
          <Field label={t('staff.pin')} inputMode="numeric" value={form.pin} onChange={(event) => setForm({ ...form, pin: event.target.value })} />
          <p className="text-xs text-stone-500">{t('staff.pinHint')}</p>
          <Field label={t('common.phone')} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> {t('staff.deactivate')}</label>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </section>
      <section className="rounded-3xl border border-line bg-white p-4">
        <h2 className="mb-3 text-xl font-semibold">{t('staff.payroll')}</h2>
        <form
          className="mb-4 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!user) return;
            void savePayroll({ user_id: payUser, period, amount_etb: Number(wage), note }, user)
              .then(() => {
                toast(t('common.saved'));
                setWage('');
                setNote('');
              })
              .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <Select label={t('common.user')} value={payUser} onChange={(event) => setPayUser(event.target.value)}>
            <option value="">—</option>
            {staff.map((row) => <option key={row.id} value={row.id}>{row.full_name}</option>)}
          </Select>
          <Field label={t('staff.period')} placeholder="2026-12" value={period} onChange={(event) => setPeriod(event.target.value)} />
          <Field label={t('common.amount')} inputMode="decimal" value={wage} onChange={(event) => setWage(event.target.value)} />
          <Field label={t('common.note')} value={note} onChange={(event) => setNote(event.target.value)} />
          <Button type="submit">{t('staff.pay')}</Button>
        </form>
        {payroll.length === 0 ? <Empty text={t('common.noData')} /> : null}
        <div className="space-y-2">
          {payroll
            .slice()
            .sort((a, b) => b.paid_at.localeCompare(a.paid_at))
            .map((row) => (
              <div key={row.id} className="flex justify-between text-sm">
                <span>{staff.find((person) => person.id === row.user_id)?.full_name} · {row.period}<span className="block text-xs text-stone-500">{formatWhen(row.paid_at, lang)}</span></span>
                <Money value={row.amount_etb} />
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}
