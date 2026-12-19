import { isAppError } from '@shared/errors';
import type { Party, PartyType, TenderChannel } from '@shared/types';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Button, Empty, Field, Modal, Money, Select, Stat } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { recordPayment, saveParty } from '@/db/repository';
import { useI18n } from '@/i18n/useI18n';
import type { MsgKey } from '@/i18n/messages';
import { formatWhen } from '@/lib/format';
import { whatsappLink } from '@/lib/receipt';

const METHODS: TenderChannel[] = ['CASH', 'TELEBIRR', 'EBIRR', 'CBE_BIRR'];

export function CreditLedger() {
  const { user, toast } = useApp();
  const { t, err, lang } = useI18n();
  const parties = useLiveQuery(() => db.parties.toArray(), []) ?? [];
  const ledger = useLiveQuery(() => db.ledger.toArray(), []) ?? [];
  const business = useLiveQuery(() => db.settings.get('business_name'), []);
  const [tab, setTab] = useState<PartyType>('CUSTOMER');
  const [selected, setSelected] = useState<Party | null>(null);
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<Party | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<TenderChannel>('CASH');
  const [note, setNote] = useState('');
  const rows = parties.filter((party) => party.party_type === tab).sort((a, b) => b.balance_etb - a.balance_etb);
  const owed = parties.filter((party) => party.party_type === 'CUSTOMER').reduce((sum, party) => sum + Math.max(0, party.balance_etb), 0);
  const debt = parties.filter((party) => party.party_type === 'SUPPLIER').reduce((sum, party) => sum + Math.max(0, party.balance_etb), 0);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('credit.title')}</h1>
        <Button onClick={() => setCreating(true)}>{tab === 'CUSTOMER' ? t('credit.newCustomer') : t('credit.newSupplier')}</Button>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Stat label={t('credit.theyOwe')} value={<Money value={owed} />} />
        <Stat label={t('credit.weOwe')} value={<Money value={debt} />} />
      </div>
      <div className="mb-3 flex gap-2">
        <Button variant={tab === 'CUSTOMER' ? 'primary' : 'ghost'} onClick={() => setTab('CUSTOMER')}>{t('credit.customers')}</Button>
        <Button variant={tab === 'SUPPLIER' ? 'primary' : 'ghost'} onClick={() => setTab('SUPPLIER')}>{t('credit.suppliers')}</Button>
      </div>
      {rows.length === 0 ? <Empty text={t('common.noData')} /> : null}
      <div className="space-y-2">
        {rows.map((party) => (
          <article key={party.id} className="rounded-2xl border border-line bg-white p-3 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{party.full_name}</div>
                <div className="text-xs text-stone-500">{party.phone_whatsapp || '—'}</div>
              </div>
              <div className="text-right">
                <div className="text-xs text-stone-500">{t('credit.balance')}</div>
                <Money value={party.balance_etb} className="font-semibold" />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="ghost" className="h-10" onClick={() => setSelected(party)}>{t('credit.statement')}</Button>
              <Button variant="soft" className="h-10" onClick={() => setPaying(party)}>{t('credit.payment')}</Button>
              <a className="inline-flex h-10 items-center rounded-xl bg-leaf px-3 text-sm font-semibold text-white" href={whatsappLink(party.phone_whatsapp, t('credit.reminderBody', { name: party.full_name, business: business?.value || 'Hamda BMS', amount: party.balance_etb.toFixed(2) }))} target="_blank" rel="noreferrer">
                {t('credit.reminder')}
              </a>
            </div>
          </article>
        ))}
      </div>

      <Modal open={creating} title={tab === 'CUSTOMER' ? t('credit.newCustomer') : t('credit.newSupplier')} onClose={() => setCreating(false)}>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!user) return;
            void saveParty({ party_type: tab, full_name: name, phone_whatsapp: phone }, user)
              .then(() => {
                setCreating(false);
                setName('');
                setPhone('');
                toast(t('common.saved'));
              })
              .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <Field label={t('common.name')} value={name} onChange={(event) => setName(event.target.value)} required />
          <Field label={t('common.phone')} value={phone} onChange={(event) => setPhone(event.target.value)} />
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(paying)} title={t('credit.payment')} onClose={() => setPaying(null)}>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!user || !paying) return;
            void recordPayment({ party_id: paying.id, amount_etb: Number(amount), method, note }, user)
              .then(() => {
                toast(t('credit.saved'));
                setPaying(null);
                setAmount('');
                setNote('');
              })
              .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <Field label={t('common.amount')} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          <Select label={t('credit.method')} value={method} onChange={(event) => setMethod(event.target.value as TenderChannel)}>
            {METHODS.map((item) => <option key={item} value={item}>{t(`pay.${item}`)}</option>)}
          </Select>
          <Field label={t('common.note')} value={note} onChange={(event) => setNote(event.target.value)} />
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(selected)} title={selected?.full_name || t('credit.statement')} onClose={() => setSelected(null)}>
        <div className="space-y-2">
          {ledger
            .filter((entry) => entry.party_id === selected?.id)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .map((entry) => (
              <div key={entry.id} className="flex items-center justify-between rounded-xl bg-white px-3 py-2 text-sm">
                <div>
                  <div>{t(`kind.${entry.kind}` as MsgKey)}</div>
                  <div className="text-xs text-stone-500">{formatWhen(entry.created_at, lang)} {entry.note}</div>
                </div>
                <Money value={entry.amount_etb} />
              </div>
            ))}
          {ledger.filter((entry) => entry.party_id === selected?.id).length === 0 ? <Empty text={t('common.noData')} /> : null}
        </div>
      </Modal>
    </div>
  );
}
