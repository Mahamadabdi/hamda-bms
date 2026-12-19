import { isAppError } from '@shared/errors';
import { formatEtb, parseMoney } from '@shared/money';
import { blankBreakdown, breakdownTotal, priceCart, resolveUnitPrice } from '@shared/pricing';
import type { Sale, SaleItem } from '@shared/types';
import { useLiveQuery } from 'dexie-react-hooks';
import { Minus, Plus, ScanLine, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarcodeScanner } from '@/components/BarcodeScanner';
import { Button, Field, Modal, Money, Select } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { checkout, openShift, saveParty } from '@/db/repository';
import { useI18n } from '@/i18n/useI18n';
import { cn } from '@/lib/cn';
import { formatWhen, initials, swatch } from '@/lib/format';
import { buildReceipt, shareOrWhatsapp, whatsappLink } from '@/lib/receipt';

const PAY_KEYS = ['cash', 'telebirr', 'ebirr', 'cbe_birr', 'credit'] as const;

export function PosCheckout() {
  const { user, toast } = useApp();
  const { t, err, lang } = useI18n();
  const products = useLiveQuery(() => db.products.filter((product) => product.active).toArray(), []) ?? [];
  const customers = useLiveQuery(() => db.parties.where('party_type').equals('CUSTOMER').toArray(), []) ?? [];
  const businessRow = useLiveQuery(() => db.settings.get('business_name'), []);
  const shift = useLiveQuery(() => (user ? db.shifts.where('[cashier_id+status]').equals([user.id, 'OPEN']).first() : undefined), [user?.id]);
  const productsRef = useRef(products);
  productsRef.current = products;
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(sessionStorage.getItem('bms_cart') || '{}') as Record<string, number>;
    } catch {
      return {};
    }
  });
  const [scanning, setScanning] = useState(false);
  const [paying, setPaying] = useState(false);
  const [discount, setDiscount] = useState('0');
  const [customerId, setCustomerId] = useState('');
  const [amounts, setAmounts] = useState<Record<(typeof PAY_KEYS)[number], string>>({ cash: '', telebirr: '', ebirr: '', cbe_birr: '', credit: '' });
  const [tendered, setTendered] = useState('');
  const [floatCash, setFloatCash] = useState('0');
  const [busy, setBusy] = useState(false);
  const [confirmCost, setConfirmCost] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [receipt, setReceipt] = useState<{ sale: Sale; items: SaleItem[]; change: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    sessionStorage.setItem('bms_cart', JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) searchRef.current?.focus();
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((product) => !q || product.name.toLowerCase().includes(q) || product.sku_barcode.includes(q) || product.category.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, query]);

  const priced = useMemo(() => {
    const lines = Object.entries(cart)
      .map(([id, qty]) => {
        const product = products.find((row) => row.id === id);
        if (!product || qty <= 0) return null;
        const resolved = resolveUnitPrice(product, qty);
        return { product, qty, ...resolved, cost: product.buying_price_etb };
      })
      .filter((line): line is NonNullable<typeof line> => Boolean(line));
    return priceCart(
      lines.map((line) => ({
        product_id: line.product.id,
        name: line.product.name,
        qty: line.qty,
        unit_price: line.price,
        unit_cost: line.cost,
        tier: line.tier,
      })),
      parseMoney(discount),
    );
  }, [cart, products, discount]);

  function add(id: string) {
    const product = products.find((row) => row.id === id);
    if (!product) return;
    const next = (cart[id] ?? 0) + 1;
    if (next > product.stock_qty) {
      toast(t('pos.stockShort'), 'err');
      return;
    }
    setCart({ ...cart, [id]: next });
  }

  const onScan = useCallback(
    (code: string) => {
      const product = productsRef.current.find((row) => row.sku_barcode === code);
      if (!product) {
        toast(t('pos.unknown'), 'err');
        return;
      }
      setCart((prev) => {
        const next = (prev[product.id] ?? 0) + 1;
        if (next > product.stock_qty) return prev;
        return { ...prev, [product.id]: next };
      });
      setScanning(false);
    },
    [t, toast],
  );

  function setQty(id: string, qty: number) {
    const product = products.find((row) => row.id === id);
    if (!product) return;
    if (qty <= 0) {
      const next = { ...cart };
      delete next[id];
      setCart(next);
      return;
    }
    if (qty > product.stock_qty) {
      toast(t('pos.stockShort'), 'err');
      return;
    }
    setCart({ ...cart, [id]: qty });
  }

  async function takePayment(allowBelow: boolean) {
    if (!user) return;
    setBusy(true);
    try {
      const breakdown = blankBreakdown();
      for (const key of PAY_KEYS) breakdown[key] = parseMoney(amounts[key]);
      const onlyCash = PAY_KEYS.filter((key) => breakdown[key] > 0).every((key) => key === 'cash') || breakdownTotal(breakdown) === 0;
      const result = await checkout(
        {
          lines: Object.entries(cart).map(([product_id, qty]) => ({ product_id, qty })),
          discount_etb: parseMoney(discount),
          customer_id: customerId || null,
          breakdown: onlyCash && !amounts.cash ? { ...blankBreakdown(), cash: priced.total } : breakdown,
          tendered_cash: onlyCash ? parseMoney(tendered) || null : null,
          allow_below_cost: allowBelow,
        },
        user,
      );
      setCart({});
      setPaying(false);
      setDiscount('0');
      setAmounts({ cash: '', telebirr: '', ebirr: '', cbe_birr: '', credit: '' });
      setTendered('');
      setConfirmCost(false);
      setReceipt({ sale: result.sale, items: result.items, change: result.change_etb });
      toast(t('pos.sold'));
    } catch (error) {
      if (isAppError(error) && error.code === 'BELOW_COST' && user.role !== 'CASHIER') {
        setConfirmCost(true);
        return;
      }
      toast(err(isAppError(error) ? error.code : 'generic'), 'err');
    } finally {
      setBusy(false);
    }
  }

  const receiptText = receipt
    ? buildReceipt({
        business: businessRow?.value || 'Hamda BMS',
        sale: receipt.sale,
        items: receipt.items,
        cashierName: user?.full_name || '',
        when: formatWhen(receipt.sale.created_at, lang),
        payLabel: (key) => t(`pay.${key === 'cash' ? 'CASH' : key === 'telebirr' ? 'TELEBIRR' : key === 'ebirr' ? 'EBIRR' : key === 'cbe_birr' ? 'CBE_BIRR' : 'CREDIT'}`),
        labels: { subtotal: t('common.subtotal'), discount: t('common.discount'), total: t('common.total'), thanks: t('rcpt.thanks'), servedBy: t('rcpt.servedBy'), change: t('rcpt.change') },
        change: receipt.change,
      })
    : '';
  const customer = customers.find((row) => row.id === receipt?.sale.customer_id);
  const entered = breakdownTotal({
    cash: parseMoney(amounts.cash),
    telebirr: parseMoney(amounts.telebirr),
    ebirr: parseMoney(amounts.ebirr),
    cbe_birr: parseMoney(amounts.cbe_birr),
    credit: parseMoney(amounts.credit),
  });
  const pureCash = PAY_KEYS.every((key) => key === 'cash' || parseMoney(amounts[key]) === 0);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <section className="order-2 lg:order-1">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{t('pos.title')}</h1>
            <p className="text-sm text-stone-500">{shift ? t('shift.opened') : t('pos.noShift')}</p>
          </div>
        </div>
        {!shift && user ? (
          <form
            className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void openShift(parseMoney(floatCash), user).then(() => toast(t('shift.opened'))).catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
            }}
          >
            <div className="min-w-40 flex-1">
              <Field label={t('shift.float')} inputMode="decimal" value={floatCash} onChange={(event) => setFloatCash(event.target.value)} />
            </div>
            <Button type="submit">{t('pos.openShiftFirst')}</Button>
          </form>
        ) : null}
        <form
          className="mb-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const exact = products.find((product) => product.sku_barcode === query.trim());
            if (exact) {
              add(exact.id);
              setQuery('');
              return;
            }
            if (visible.length === 1) add(visible[0].id);
          }}
        >
          <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('common.search')} className="h-12 flex-1 rounded-xl border border-line bg-white px-3 outline-none focus:border-leaf" />
          <Button variant="ghost" onClick={() => setScanning(true)} aria-label={t('pos.scan')}>
            <ScanLine size={18} /> {t('pos.scan')}
          </Button>
        </form>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {visible.map((product) => {
            const low = product.stock_qty <= product.low_stock_threshold;
            return (
              <button key={product.id} className="rounded-2xl border border-line bg-white p-3 text-left shadow-card disabled:opacity-40" disabled={product.stock_qty <= 0} onClick={() => add(product.id)}>
                <div className={cn('grid h-10 w-10 place-items-center rounded-xl text-sm font-bold', swatch(product.name))}>{initials(product.name)}</div>
                <div className="mt-2 line-clamp-2 text-sm font-semibold">{product.name}</div>
                <div className="mt-1 text-sm font-semibold text-leaf">ETB {formatEtb(product.retail_price_etb)}</div>
                <div className={cn('text-xs', low ? 'text-red-700' : 'text-stone-500')}>{t('product.stock')} {product.stock_qty}</div>
              </button>
            );
          })}
        </div>
      </section>
      <aside className="order-1 rounded-3xl border border-line bg-white p-4 shadow-card lg:sticky lg:top-20 lg:h-fit lg:order-2">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">{t('pos.cart')}</h2>
          <button className="text-sm text-stone-500" onClick={() => setCart({})}>{t('pos.clear')}</button>
        </div>
        {priced.lines.length === 0 ? <p className="py-8 text-center text-sm text-stone-500">{t('pos.emptyCart')}</p> : null}
        <div className="space-y-3">
          {priced.lines.map((line) => (
            <div key={line.product_id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-medium">{line.name}</div>
                  <div className="text-xs text-stone-500">
                    ETB {formatEtb(line.unit_price)} {t('pos.each')}
                    {line.tier === 'WHOLESALE' ? <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">{t('pos.wholesale')}</span> : null}
                  </div>
                </div>
                <div className="text-sm font-semibold"><Money value={line.line_total_etb} /></div>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <button className="grid h-9 w-9 place-items-center rounded-lg border border-line" onClick={() => setQty(line.product_id, line.qty - 1)} aria-label="-"><Minus size={14} /></button>
                <span className="num w-6 text-center">{line.qty}</span>
                <button className="grid h-9 w-9 place-items-center rounded-lg border border-line" onClick={() => setQty(line.product_id, line.qty + 1)} aria-label="+"><Plus size={14} /></button>
                <button className="ml-auto text-stone-400" onClick={() => setQty(line.product_id, 0)} aria-label={t('common.delete')}><Trash2 size={16} /></button>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-lg font-semibold">
          <span>{t('common.total')}</span>
          <Money value={priced.total} />
        </div>
        <Button className="mt-3 w-full" disabled={priced.lines.length === 0} onClick={() => setPaying(true)}>{t('pos.charge')}</Button>
      </aside>

      <BarcodeScanner open={scanning} onClose={() => setScanning(false)} onResult={onScan} />

      <Modal open={paying} title={t('pos.checkout')} onClose={() => setPaying(false)} wide>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('common.discount')} inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} />
          <Select label={t('pos.customer')} value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
            <option value="">{t('pos.walkIn')}</option>
            {customers.map((row) => (
              <option key={row.id} value={row.id}>{row.full_name}</option>
            ))}
          </Select>
        </div>
        <button className="mt-2 text-sm font-medium text-leaf" onClick={() => setAddingCustomer(true)}>{t('pos.newCustomer')}</button>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {PAY_KEYS.map((key) => (
            <Field
              key={key}
              label={t(`pay.${key === 'cash' ? 'CASH' : key === 'telebirr' ? 'TELEBIRR' : key === 'ebirr' ? 'EBIRR' : key === 'cbe_birr' ? 'CBE_BIRR' : 'CREDIT'}`)}
              inputMode="decimal"
              value={amounts[key]}
              onChange={(event) => setAmounts({ ...amounts, [key]: event.target.value })}
            />
          ))}
        </div>
        {pureCash ? <div className="mt-3"><Field label={t('pos.tendered')} inputMode="decimal" value={tendered} onChange={(event) => setTendered(event.target.value)} /></div> : null}
        <div className="mt-3 flex items-center justify-between text-sm">
          <span>{t('pos.remaining')}</span>
          <Money value={priced.total - entered} />
        </div>
        {parseMoney(tendered) > priced.total && pureCash ? (
          <div className="mt-1 flex items-center justify-between text-sm">
            <span>{t('pos.changeDue')}</span>
            <Money value={parseMoney(tendered) - priced.total} />
          </div>
        ) : null}
        <div className="mt-4 flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={() => setPaying(false)}>{t('common.cancel')}</Button>
          <Button className="flex-1" disabled={busy} onClick={() => void takePayment(false)}>{t('pos.checkout')}</Button>
        </div>
      </Modal>

      <Modal open={confirmCost} title={t('pos.belowCostWarn')} onClose={() => setConfirmCost(false)}>
        <p className="mb-4 text-sm">{t('pos.belowCostWarn')}</p>
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={() => setConfirmCost(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void takePayment(true)}>{t('common.confirm')}</Button>
        </div>
      </Modal>

      <Modal open={addingCustomer} title={t('pos.newCustomer')} onClose={() => setAddingCustomer(false)}>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!user) return;
            void saveParty({ party_type: 'CUSTOMER', full_name: newName, phone_whatsapp: newPhone }, user)
              .then((party) => {
                setCustomerId(party.id);
                setNewName('');
                setNewPhone('');
                setAddingCustomer(false);
              })
              .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <Field label={t('common.name')} value={newName} onChange={(event) => setNewName(event.target.value)} required />
          <Field label={t('common.phone')} value={newPhone} onChange={(event) => setNewPhone(event.target.value)} />
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(receipt)} title={receipt?.sale.receipt_number || t('pos.sold')} onClose={() => setReceipt(null)}>
        <pre className="whitespace-pre-wrap rounded-2xl bg-white p-3 text-sm">{receiptText}</pre>
        <div className="mt-3 flex gap-2">
          <a className="inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-leaf font-semibold text-white" href={whatsappLink(customer?.phone_whatsapp, receiptText)} target="_blank" rel="noreferrer">
            {t('common.whatsapp')}
          </a>
          <Button variant="ghost" className="flex-1" onClick={() => void shareOrWhatsapp(businessRow?.value || 'Hamda BMS', receiptText, customer?.phone_whatsapp)}>
            {t('common.share')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
