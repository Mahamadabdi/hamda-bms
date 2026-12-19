import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { AppError } from '../shared/errors';
import { marginPct, round2, unitProfit, uid } from '../shared/money';
import { blankBreakdown, methodOf, paymentsMatch, priceCart, resolveUnitPrice } from '../shared/pricing';
import { buildSeed } from '../shared/seed';
import type { Product, Sale, SaleItem, User } from '../shared/types';
import { applyEvent } from '../server/applyEvent';
import { createFileStore, hashPin } from '../server/fileStore';

const hash = createHash('sha256').update('1234').digest('hex');
assert.equal(hash, '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4');
assert.equal(hashPin('1234'), hash);
assert.equal(unitProfit(420, 280), 140);
assert.equal(marginPct(420, 280), 33.33);

const water = {
  retail_price_etb: 22,
  wholesale_price_etb: 18,
  wholesale_min_qty: 12,
};
assert.equal(resolveUnitPrice(water, 12).tier, 'WHOLESALE');
assert.equal(resolveUnitPrice(water, 11).price, 22);

const cart = priceCart(
  [
    { product_id: 'a', name: 'A', qty: 1, unit_price: 100, unit_cost: 40, tier: 'RETAIL' },
    { product_id: 'b', name: 'B', qty: 1, unit_price: 100, unit_cost: 50, tier: 'RETAIL' },
  ],
  10,
);
assert.equal(cart.total, 190);
assert.equal(round2(cart.lines.reduce((sum, line) => sum + line.line_total_etb, 0)), 190);
assert.equal(cart.belowCost, false);

const below = priceCart([{ product_id: 'c', name: 'C', qty: 1, unit_price: 10, unit_cost: 20, tier: 'RETAIL' }], 0);
assert.equal(below.belowCost, true);

const pay = blankBreakdown();
pay.cash = 100;
pay.telebirr = 90;
assert.equal(paymentsMatch(190, pay), true);
assert.equal(methodOf(pay), 'SPLIT');

const seed = buildSeed({ hashPin: (pin) => pin, now: new Date('2026-12-14T09:00:00') });
assert.equal(seed.products.length, 15);
const abebe = seed.parties.find((party) => party.full_name === 'Abebe Bekele');
const kebede = seed.parties.find((party) => party.full_name === 'Kebede Worku');
assert.ok(abebe && kebede);
const creditFor = (id: string) => round2(seed.sales.filter((sale) => sale.customer_id === id).reduce((sum, sale) => sum + sale.payment_breakdown.credit, 0));
assert.equal(abebe.balance_etb, creditFor(abebe.id));
assert.equal(kebede.balance_etb, creditFor(kebede.id));
assert.equal(seed.parties.find((party) => party.party_type === 'SUPPLIER')?.balance_etb, 5400);
assert.ok(seed.products.some((product) => product.stock_qty <= product.low_stock_threshold));
const wholesaleSale = seed.sale_items.find((item) => item.price_tier === 'WHOLESALE');
assert.ok(wholesaleSale);
for (const sale of seed.sales) assert.equal(paymentsMatch(sale.total_etb, sale.payment_breakdown), true);

const dir = mkdtempSync(join(tmpdir(), 'hamda-bms-'));
try {
  const store = await createFileStore(join(dir, 'bms.json'));
  const owner = await store.read(async (repo) => (await repo.list<User>('users')).find((user) => user.username === 'hamda'));
  const cashier = await store.read(async (repo) => (await repo.list<User>('users')).find((user) => user.role === 'CASHIER'));
  assert.ok(owner && cashier);
  assert.equal(owner.pin_hash, hash);

  const product = await store.read(async (repo) => (await repo.list<Product>('products'))[0]);
  const before = product.stock_qty;
  await store.transaction((repo) =>
    applyEvent(
      repo,
      { id: uid(), created_at: new Date().toISOString(), op: 'STOCK_DELTA', payload: { product_id: product.id, delta: 4, note: 'count' } },
      owner,
    ),
  );
  const after = await store.read(async (repo) => repo.get<Product>('products', product.id));
  assert.equal(after?.stock_qty, before + 4);

  const duplicateId = uid();
  const line: SaleItem = {
    id: uid(),
    sale_id: uid(),
    product_id: product.id,
    product_name: product.name,
    qty: 1,
    unit_price_sold_etb: product.retail_price_etb,
    unit_cost_at_sale_etb: product.buying_price_etb,
    line_total_etb: product.retail_price_etb,
    line_profit_etb: round2(product.retail_price_etb - product.buying_price_etb),
    price_tier: 'RETAIL',
  };
  const sale: Sale = {
    id: line.sale_id,
    receipt_number: 'HM-TEST-1',
    customer_id: null,
    cashier_id: cashier.id,
    shift_id: null,
    subtotal_etb: line.line_total_etb,
    discount_etb: 0,
    total_etb: line.line_total_etb,
    total_cost_etb: product.buying_price_etb,
    net_profit_etb: line.line_profit_etb,
    payment_method: 'CASH',
    payment_breakdown: { cash: line.line_total_etb, telebirr: 0, ebirr: 0, cbe_birr: 0, credit: 0 },
    sync_status: 'PENDING',
    created_at: new Date().toISOString(),
  };
  const event = { id: duplicateId, created_at: sale.created_at, op: 'SALE_CREATE' as const, payload: { sale, items: [line] } };
  await store.transaction((repo) => applyEvent(repo, event, cashier));
  await store.transaction((repo) => applyEvent(repo, event, cashier));
  const stock = await store.read(async (repo) => repo.get<Product>('products', product.id));
  assert.equal(stock?.stock_qty, before + 4 - 1);

  await assert.rejects(
    store.transaction((repo) =>
      applyEvent(repo, { id: uid(), created_at: new Date().toISOString(), op: 'PAYROLL_CREATE', payload: { id: uid(), user_id: cashier.id, period: '2026-12', amount_etb: 10, note: '', paid_at: new Date().toISOString(), created_by: cashier.id } }, cashier),
    ),
    (error: unknown) => error instanceof AppError && error.code === 'FORBIDDEN',
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log('Hamda BMS self-check passed');
