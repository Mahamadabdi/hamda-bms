import { isAppError } from '@shared/errors';
import { formatEtb } from '@shared/money';
import { can } from '@shared/permissions';
import type { Product } from '@shared/types';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { ProductForm } from '@/components/ProductForm';
import { Button, Empty, Field, Money, Select, Stat } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { archiveProduct, receiveStock } from '@/db/repository';
import { useI18n } from '@/i18n/useI18n';
import { cn } from '@/lib/cn';

export function InventoryPage() {
  const { user, toast } = useApp();
  const { t, err } = useI18n();
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const suppliers = useLiveQuery(() => db.parties.where('party_type').equals('SUPPLIER').toArray(), []) ?? [];
  const [query, setQuery] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Product | null | undefined>(undefined);
  const [receive, setReceive] = useState<Product | null>(null);
  const [qty, setQty] = useState('1');
  const [cost, setCost] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [onCredit, setOnCredit] = useState(true);
  const [updateCost, setUpdateCost] = useState(true);
  const [note, setNote] = useState('');
  const seeCost = user ? can(user.role, 'costs') : false;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((product) => (showArchived ? true : product.active))
      .filter((product) => !lowOnly || product.stock_qty <= product.low_stock_threshold)
      .filter((product) => !q || product.name.toLowerCase().includes(q) || product.sku_barcode.includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, query, lowOnly, showArchived]);

  const active = products.filter((product) => product.active);
  const costValue = active.reduce((sum, product) => sum + product.stock_qty * product.buying_price_etb, 0);
  const retailValue = active.reduce((sum, product) => sum + product.stock_qty * product.retail_price_etb, 0);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('inv.title')}</h1>
          <p className="text-sm text-stone-500">{active.filter((product) => product.stock_qty <= product.low_stock_threshold).length} {t('inv.lowOnly')}</p>
        </div>
        <Button onClick={() => setEditing(null)}>{t('product.new')}</Button>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        {seeCost ? <Stat label={t('inv.valueCost')} value={<Money value={costValue} />} /> : null}
        <Stat label={t('inv.valueRetail')} value={<Money value={retailValue} />} />
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('common.search')} className="h-12 min-w-48 flex-1 rounded-xl border border-line bg-white px-3" />
        <Button variant={lowOnly ? 'primary' : 'ghost'} onClick={() => setLowOnly((value) => !value)}>{t('inv.lowOnly')}</Button>
        <Button variant={showArchived ? 'primary' : 'ghost'} onClick={() => setShowArchived((value) => !value)}>{t('product.activeOnly')}</Button>
      </div>
      {rows.length === 0 ? <Empty text={t('common.noData')} /> : null}
      <div className="space-y-2">
        {rows.map((product) => {
          const low = product.stock_qty <= product.low_stock_threshold;
          return (
            <article key={product.id} className={cn('rounded-2xl border border-line bg-white p-3 shadow-card', !product.active && 'opacity-60')}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{product.name}</div>
                  <div className="text-xs text-stone-500">{product.category} · {product.sku_barcode || '—'}</div>
                </div>
                <div className={cn('num text-sm font-semibold', low && 'text-red-700')}>{t('product.stock')} {product.stock_qty}</div>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span>{t('product.retail')} ETB {formatEtb(product.retail_price_etb)}</span>
                {product.wholesale_price_etb != null ? <span>{t('product.wholesale')} ETB {formatEtb(product.wholesale_price_etb)} / {product.wholesale_min_qty}</span> : null}
                {seeCost ? <span>{t('product.buying')} ETB {formatEtb(product.buying_price_etb)}</span> : null}
              </div>
              <div className="mt-3 flex gap-2">
                <Button variant="ghost" className="h-10" onClick={() => setEditing(product)}>{t('common.edit')}</Button>
                <Button variant="soft" className="h-10" onClick={() => { setReceive(product); setCost(String(product.buying_price_etb)); }}>{t('inv.restock')}</Button>
                <Button variant="ghost" className="h-10" onClick={() => {
                  if (!user) return;
                  void archiveProduct(product.id, user).catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
                }}>{product.active ? t('product.archive') : t('product.archived')}</Button>
              </div>
            </article>
          );
        })}
      </div>
      {editing !== undefined ? <ProductForm key={editing?.id ?? 'new'} open product={editing} onClose={() => setEditing(undefined)} /> : null}
      {receive && user ? (
        <form
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            void receiveStock(
              {
                product_id: receive.id,
                qty: Number(qty),
                unit_cost_etb: Number(cost) || 0,
                update_cost: updateCost,
                supplier_id: supplierId || null,
                on_credit: onCredit && Boolean(supplierId),
                note,
              },
              user,
            )
              .then(() => {
                toast(t('inv.saved'));
                setReceive(null);
                setQty('1');
                setNote('');
              })
              .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <button type="button" className="absolute inset-0 bg-ink/40" onClick={() => setReceive(null)} />
          <div className="relative w-full max-w-lg rounded-t-3xl bg-paper p-4 sm:rounded-3xl">
            <h2 className="mb-3 text-lg font-semibold">{t('inv.restock')} · {receive.name}</h2>
            <div className="grid gap-3">
              <Field label={t('common.qty')} inputMode="numeric" value={qty} onChange={(event) => setQty(event.target.value)} />
              {seeCost ? <Field label={t('product.buying')} inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} /> : null}
              <Select label={t('inv.supplier')} value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
                <option value="">—</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.full_name}</option>)}
              </Select>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onCredit} onChange={(event) => setOnCredit(event.target.checked)} /> {t('inv.onCredit')}</label>
              {seeCost ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={updateCost} onChange={(event) => setUpdateCost(event.target.checked)} /> {t('inv.updateCost')}</label> : null}
              <Field label={t('common.note')} value={note} onChange={(event) => setNote(event.target.value)} />
              <Button type="submit">{t('common.save')}</Button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}
