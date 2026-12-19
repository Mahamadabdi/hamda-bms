import { isAppError } from '@shared/errors';
import { marginPct, parseMoney, unitProfit } from '@shared/money';
import { can } from '@shared/permissions';
import type { Product } from '@shared/types';
import { useState } from 'react';
import { BarcodeScanner } from '@/components/BarcodeScanner';
import { Button, Field, Modal, Money } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { saveProduct } from '@/db/repository';
import { useI18n } from '@/i18n/useI18n';

export function ProductForm({ open, product, onClose }: { open: boolean; product: Product | null; onClose: () => void }) {
  const { user, toast } = useApp();
  const { t, err } = useI18n();
  const seeCost = user ? can(user.role, 'costs') : false;
  const [sku, setSku] = useState(product?.sku_barcode ?? '');
  const [name, setName] = useState(product?.name ?? '');
  const [category, setCategory] = useState(product?.category ?? 'Grocery');
  const [buying, setBuying] = useState(String(product?.buying_price_etb ?? ''));
  const [retail, setRetail] = useState(String(product?.retail_price_etb ?? ''));
  const [wholesale, setWholesale] = useState(product?.wholesale_price_etb == null ? '' : String(product.wholesale_price_etb));
  const [minQty, setMinQty] = useState(String(product?.wholesale_min_qty ?? 10));
  const [stock, setStock] = useState(String(product?.stock_qty ?? 0));
  const [low, setLow] = useState(String(product?.low_stock_threshold ?? 5));
  const [scan, setScan] = useState(false);
  const buy = parseMoney(buying);
  const sell = parseMoney(retail);
  const whole = wholesale.trim() ? parseMoney(wholesale) : null;

  return (
    <>
      <Modal open={open} title={product ? t('product.edit') : t('product.new')} onClose={onClose} wide>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!user) return;
            void saveProduct(
              {
                id: product?.id,
                sku_barcode: sku,
                name,
                category,
                buying_price_etb: buy,
                retail_price_etb: sell,
                wholesale_price_etb: whole,
                wholesale_min_qty: Number(minQty) || 10,
                stock_qty: Number(stock) || 0,
                low_stock_threshold: Number(low) || 0,
              },
              user,
            )
              .then(() => {
                toast(t('product.saved'));
                onClose();
              })
              .catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
          }}
        >
          <Field label={t('common.name')} value={name} onChange={(event) => setName(event.target.value)} required />
          <div className="flex gap-2">
            <div className="flex-1">
              <Field label={t('product.barcode')} value={sku} onChange={(event) => setSku(event.target.value)} />
            </div>
            <Button className="mt-6" variant="ghost" onClick={() => setScan(true)}>{t('pos.scan')}</Button>
          </div>
          <Field label={t('common.category')} value={category} onChange={(event) => setCategory(event.target.value)} list="bms-categories" />
          <datalist id="bms-categories">
            {['Grocery', 'Spices', 'Beverages', 'Dairy', 'Household'].map((item) => <option key={item} value={item} />)}
          </datalist>
          {seeCost ? <Field label={t('product.buying')} inputMode="decimal" value={buying} onChange={(event) => setBuying(event.target.value)} /> : null}
          <Field label={t('product.retail')} inputMode="decimal" value={retail} onChange={(event) => setRetail(event.target.value)} />
          <Field label={t('product.wholesale')} inputMode="decimal" value={wholesale} onChange={(event) => setWholesale(event.target.value)} />
          <Field label={t('product.wholesaleMin')} inputMode="numeric" value={minQty} onChange={(event) => setMinQty(event.target.value)} />
          <Field label={t('product.stock')} inputMode="numeric" value={stock} onChange={(event) => setStock(event.target.value)} />
          <Field label={t('product.lowStock')} inputMode="numeric" value={low} onChange={(event) => setLow(event.target.value)} />
          {seeCost ? (
            <div className="rounded-2xl bg-mint p-3 text-sm sm:col-span-2">
              <div className="flex justify-between"><span>{t('product.unitProfit')}</span><Money value={unitProfit(sell, buy)} /></div>
              <div className="mt-1 flex justify-between"><span>{t('product.margin')}</span><span className="num">{marginPct(sell, buy).toFixed(2)}%</span></div>
              {whole != null ? (
                <div className="mt-1 flex justify-between"><span>{t('product.wholesale')}</span><span className="num">{marginPct(whole, buy).toFixed(2)}%</span></div>
              ) : null}
              {sell > 0 && sell < buy ? <p className="mt-2 text-red-700">{t('product.belowCost')}</p> : null}
            </div>
          ) : null}
          <Button className="sm:col-span-2" type="submit">{t('common.save')}</Button>
        </form>
      </Modal>
      <BarcodeScanner open={scan} onClose={() => setScan(false)} onResult={(code) => { setSku(code); setScan(false); }} />
    </>
  );
}
