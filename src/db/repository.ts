import { AppError } from '@shared/errors';
import { nowIso, parseMoney, round2, uid } from '@shared/money';
import { can } from '@shared/permissions';
import { blankBreakdown, methodOf, paymentsMatch, priceCart, resolveUnitPrice } from '@shared/pricing';
import { buildSeed } from '@shared/seed';
import { expectedTenders, varianceOf } from '@shared/shiftMath';
import type {
  Expense,
  Party,
  PartyType,
  PaymentBreakdown,
  Payroll,
  Product,
  Role,
  Sale,
  SaleItem,
  SyncOp,
  TenderChannel,
  User,
} from '@shared/types';
import { sha256 } from '@/lib/hash';
import { db, seedIfEmpty } from './dexieDb';

const WRITE = [db.users, db.products, db.parties, db.sales, db.sale_items, db.ledger, db.shifts, db.z_reports, db.movements, db.expenses, db.payroll, db.sync_queue, db.settings];

async function enqueue(op: SyncOp, payload: unknown): Promise<void> {
  await db.sync_queue.add({
    id: uid(),
    created_at: nowIso(),
    op,
    payload,
    status: 'PENDING',
  });
}

export async function ensureSeed(): Promise<void> {
  await seedIfEmpty(async () => {
    const existing = await db.settings.get('seeded');
    if (existing?.value === '1') return;
    const data = buildSeed({ hashPin: (pin) => pin, now: new Date() });
    const users = await Promise.all(
      data.users.map(async (user) => ({ ...user, pin_hash: await sha256(user.pin_hash) })),
    );
    const ready = { ...data, users };
    await db.transaction('rw', WRITE, async () => {
      if ((await db.settings.get('seeded'))?.value === '1') return;
      await db.users.bulkAdd(ready.users);
      await db.products.bulkAdd(ready.products);
      await db.parties.bulkAdd(ready.parties);
      await db.sales.bulkAdd(ready.sales);
      await db.sale_items.bulkAdd(ready.sale_items);
      await db.ledger.bulkAdd(ready.ledger);
      await db.expenses.bulkAdd(ready.expenses);
      await db.payroll.bulkAdd(ready.payroll);
      await db.settings.bulkAdd([
        { key: 'seeded', value: '1' },
        { key: 'business_name', value: 'Hamda BMS' },
        { key: 'receipt_seq', value: '100' },
        { key: 'sync_cursor', value: '1970-01-01T00:00:00.000Z' },
      ]);
    });
  });
}

export async function openShiftFor(cashierId: string) {
  return db.shifts.where('[cashier_id+status]').equals([cashierId, 'OPEN']).first();
}

export interface ProductInput {
  id?: string;
  sku_barcode: string;
  name: string;
  category: string;
  buying_price_etb: number;
  retail_price_etb: number;
  wholesale_price_etb: number | null;
  wholesale_min_qty: number;
  stock_qty: number;
  low_stock_threshold: number;
}

export async function saveProduct(input: ProductInput, actor: User): Promise<Product> {
  if (!can(actor.role, 'inventory')) throw new AppError('FORBIDDEN');
  const name = input.name.trim();
  if (!name) throw new AppError('REQUIRED');
  const sku = input.sku_barcode.trim();
  if (sku) {
    const dup = await db.products.where('sku_barcode').equals(sku).first();
    if (dup && dup.id !== input.id) throw new AppError('BARCODE');
  }
  const existing = input.id ? await db.products.get(input.id) : undefined;
  const seeCost = can(actor.role, 'costs');
  const buying = seeCost ? round2(input.buying_price_etb) : (existing?.buying_price_etb ?? 0);
  const wholesale = input.wholesale_price_etb == null ? null : round2(input.wholesale_price_etb);
  if (buying < 0 || input.retail_price_etb < 0 || (wholesale != null && wholesale < 0)) throw new AppError('AMOUNT');
  const stockTarget = Math.max(0, Math.trunc(Number.isFinite(input.stock_qty) ? input.stock_qty : 0));
  const now = nowIso();
  const product: Product = {
    id: existing?.id ?? uid(),
    sku_barcode: sku,
    name,
    category: input.category.trim() || 'General',
    buying_price_etb: buying,
    retail_price_etb: round2(input.retail_price_etb),
    wholesale_price_etb: wholesale,
    wholesale_min_qty: Math.max(1, Math.trunc(input.wholesale_min_qty || 10)),
    stock_qty: existing ? existing.stock_qty : stockTarget,
    low_stock_threshold: Math.max(0, Math.trunc(input.low_stock_threshold || 0)),
    active: existing?.active ?? true,
    updated_at: now,
  };
  const delta = existing ? stockTarget - existing.stock_qty : 0;
  if (existing && product.stock_qty + delta < 0) throw new AppError('STOCK');

  await db.transaction('rw', [db.products, db.sync_queue], async () => {
    if (existing && delta !== 0) product.stock_qty = existing.stock_qty + delta;
    await db.products.put(product);
    await enqueue('PRODUCT_UPSERT', existing ? { ...product, stock_qty: existing.stock_qty } : product);
    if (existing && delta !== 0) {
      await enqueue('STOCK_DELTA', { product_id: product.id, delta, note: 'Count' });
    }
  });
  return product;
}

export async function archiveProduct(id: string, actor: User): Promise<void> {
  if (!can(actor.role, 'inventory')) throw new AppError('FORBIDDEN');
  const product = await db.products.get(id);
  if (!product) throw new AppError('NOT_FOUND');
  const next = { ...product, active: !product.active, updated_at: nowIso() };
  await db.transaction('rw', [db.products, db.sync_queue], async () => {
    await db.products.put(next);
    await enqueue('PRODUCT_UPSERT', next);
  });
}

export async function receiveStock(
  input: {
    product_id: string;
    qty: number;
    unit_cost_etb: number;
    update_cost: boolean;
    supplier_id?: string | null;
    on_credit: boolean;
    note: string;
  },
  actor: User,
): Promise<void> {
  if (!can(actor.role, 'inventory')) throw new AppError('FORBIDDEN');
  const qty = Math.trunc(input.qty);
  if (!qty) throw new AppError('AMOUNT');
  const product = await db.products.get(input.product_id);
  if (!product) throw new AppError('NOT_FOUND');
  if (product.stock_qty + qty < 0) throw new AppError('STOCK');
  const cost = round2(Math.max(0, input.unit_cost_etb));
  const credit = input.on_credit && input.supplier_id && qty > 0 ? round2(qty * cost) : 0;
  const now = nowIso();
  const ledgerId = credit > 0 ? uid() : null;
  await db.transaction('rw', [db.products, db.parties, db.ledger, db.sync_queue], async () => {
    const patch: Partial<Product> = { stock_qty: product.stock_qty + qty, updated_at: now };
    if (input.update_cost && qty > 0 && can(actor.role, 'costs')) patch.buying_price_etb = cost;
    await db.products.update(product.id, patch);
    if (credit > 0 && input.supplier_id && ledgerId) {
      const party = await db.parties.get(input.supplier_id);
      if (!party || party.party_type !== 'SUPPLIER') throw new AppError('NOT_FOUND');
      await db.parties.update(party.id, { balance_etb: round2(party.balance_etb + credit), updated_at: now });
      await db.ledger.add({
        id: ledgerId,
        party_id: party.id,
        kind: 'SUPPLY_CREDIT',
        amount_etb: credit,
        note: input.note.trim() || product.name,
        sale_id: null,
        created_at: now,
      });
    }
    await enqueue('STOCK_DELTA', {
      product_id: product.id,
      delta: qty,
      unit_cost_etb: input.update_cost && qty > 0 && can(actor.role, 'costs') ? cost : null,
      supplier_id: input.supplier_id ?? null,
      credit_amount_etb: credit,
      ledger_id: ledgerId,
      note: input.note.trim(),
    });
  });
}

export interface CheckoutInput {
  lines: { product_id: string; qty: number }[];
  discount_etb: number;
  customer_id?: string | null;
  breakdown: PaymentBreakdown;
  tendered_cash?: number | null;
  allow_below_cost?: boolean;
}

export async function checkout(input: CheckoutInput, actor: User): Promise<{ sale: Sale; items: SaleItem[]; change_etb: number }> {
  if (!can(actor.role, 'sell')) throw new AppError('FORBIDDEN');
  const qtyMap = new Map<string, number>();
  for (const line of input.lines) {
    const qty = Math.trunc(line.qty);
    if (qty > 0) qtyMap.set(line.product_id, (qtyMap.get(line.product_id) ?? 0) + qty);
  }
  if (qtyMap.size === 0) throw new AppError('EMPTY');

  return db.transaction('rw', [db.products, db.sales, db.sale_items, db.parties, db.ledger, db.shifts, db.settings, db.sync_queue], async () => {
    const shift = await db.shifts.where('[cashier_id+status]').equals([actor.id, 'OPEN']).first();
    if (!shift) throw new AppError('NO_SHIFT');
    const pricedInputs = [];
    for (const [productId, qty] of qtyMap) {
      const product = await db.products.get(productId);
      if (!product || !product.active) throw new AppError('NOT_FOUND');
      if (product.stock_qty < qty) throw new AppError('STOCK');
      const resolved = resolveUnitPrice(product, qty);
      pricedInputs.push({
        product_id: product.id,
        name: product.name,
        qty,
        unit_price: resolved.price,
        unit_cost: product.buying_price_etb,
        tier: resolved.tier,
      });
    }
    const priced = priceCart(pricedInputs, parseMoney(input.discount_etb));
    if (priced.belowCost && (!input.allow_below_cost || !can(actor.role, 'belowCost'))) throw new AppError('BELOW_COST');

    let breakdown: PaymentBreakdown = {
      cash: round2(input.breakdown.cash || 0),
      telebirr: round2(input.breakdown.telebirr || 0),
      ebirr: round2(input.breakdown.ebirr || 0),
      cbe_birr: round2(input.breakdown.cbe_birr || 0),
      credit: round2(input.breakdown.credit || 0),
    };
    let change = 0;
    const tendered = input.tendered_cash == null ? null : round2(input.tendered_cash);
    if (methodOf(breakdown) === 'CASH' && tendered != null && tendered > 0) {
      if (tendered + 0.001 < priced.total) throw new AppError('SHORT');
      change = round2(tendered - priced.total);
      breakdown = { ...blankBreakdown(), cash: priced.total };
    }
    if ([breakdown.cash, breakdown.telebirr, breakdown.ebirr, breakdown.cbe_birr, breakdown.credit].some((n) => n < 0)) {
      throw new AppError('AMOUNT');
    }
    if (!paymentsMatch(priced.total, breakdown)) throw new AppError('PAYMENT');
    if (breakdown.credit > 0 && !input.customer_id) throw new AppError('NEED_CUSTOMER');

    const now = nowIso();
    const seq = Number((await db.settings.get('receipt_seq'))?.value ?? '100') + 1;
    const ymd = now.slice(0, 10).replace(/-/g, '');
    const sale: Sale = {
      id: uid(),
      receipt_number: `HM-${ymd}-${String(seq).padStart(4, '0')}`,
      customer_id: input.customer_id || null,
      cashier_id: actor.id,
      shift_id: shift.id,
      subtotal_etb: priced.subtotal,
      discount_etb: priced.discount,
      total_etb: priced.total,
      total_cost_etb: priced.totalCost,
      net_profit_etb: priced.profit,
      payment_method: methodOf(breakdown),
      payment_breakdown: breakdown,
      sync_status: 'PENDING',
      created_at: now,
    };
    const items: SaleItem[] = priced.lines.map((line) => ({
      id: uid(),
      sale_id: sale.id,
      product_id: line.product_id,
      product_name: line.name,
      qty: line.qty,
      unit_price_sold_etb: line.unit_price_sold_etb,
      unit_cost_at_sale_etb: line.unit_cost,
      line_total_etb: line.line_total_etb,
      line_profit_etb: line.line_profit_etb,
      price_tier: line.tier,
    }));
    const creditLedgerId = breakdown.credit > 0 ? uid() : null;
    for (const item of items) {
      const product = await db.products.get(item.product_id);
      if (!product || product.stock_qty < item.qty) throw new AppError('STOCK');
      await db.products.update(product.id, { stock_qty: product.stock_qty - item.qty, updated_at: now });
    }
    await db.sales.add(sale);
    await db.sale_items.bulkAdd(items);
    await db.settings.put({ key: 'receipt_seq', value: String(seq) });
    if (creditLedgerId && input.customer_id) {
      const party = await db.parties.get(input.customer_id);
      if (!party || party.party_type !== 'CUSTOMER') throw new AppError('NEED_CUSTOMER');
      await db.parties.update(party.id, { balance_etb: round2(party.balance_etb + breakdown.credit), updated_at: now });
      await db.ledger.add({
        id: creditLedgerId,
        party_id: party.id,
        kind: 'SALE_CREDIT',
        amount_etb: breakdown.credit,
        note: sale.receipt_number,
        sale_id: sale.id,
        created_at: now,
      });
    }
    await enqueue('SALE_CREATE', { sale, items, credit_ledger_id: creditLedgerId });
    return { sale, items, change_etb: change };
  });
}

export async function saveParty(
  input: { id?: string; party_type: PartyType; full_name: string; phone_whatsapp: string },
  actor: User,
): Promise<Party> {
  if (input.party_type === 'SUPPLIER' && !can(actor.role, 'ledger')) throw new AppError('FORBIDDEN');
  if (input.party_type === 'CUSTOMER' && !can(actor.role, 'sell')) throw new AppError('FORBIDDEN');
  const name = input.full_name.trim();
  if (!name) throw new AppError('REQUIRED');
  const existing = input.id ? await db.parties.get(input.id) : undefined;
  const party: Party = {
    id: existing?.id ?? uid(),
    party_type: existing?.party_type ?? input.party_type,
    full_name: name,
    phone_whatsapp: input.phone_whatsapp.trim(),
    balance_etb: existing?.balance_etb ?? 0,
    updated_at: nowIso(),
  };
  await db.transaction('rw', [db.parties, db.sync_queue], async () => {
    await db.parties.put(party);
    await enqueue('PARTY_UPSERT', party);
  });
  return party;
}

export async function recordPayment(
  input: { party_id: string; amount_etb: number; method: TenderChannel; note: string },
  actor: User,
): Promise<void> {
  if (!can(actor.role, 'ledger')) throw new AppError('FORBIDDEN');
  const amount = round2(input.amount_etb);
  if (amount <= 0) throw new AppError('AMOUNT');
  const party = await db.parties.get(input.party_id);
  if (!party) throw new AppError('NOT_FOUND');
  if (amount > party.balance_etb + 0.001) throw new AppError('AMOUNT');
  const shift = await openShiftFor(actor.id);
  const now = nowIso();
  const ledgerId = uid();
  const movementId = shift ? uid() : null;
  await db.transaction('rw', [db.parties, db.ledger, db.movements, db.sync_queue], async () => {
    await db.parties.update(party.id, { balance_etb: round2(party.balance_etb - amount), updated_at: now });
    await db.ledger.add({
      id: ledgerId,
      party_id: party.id,
      kind: party.party_type === 'CUSTOMER' ? 'CUSTOMER_PAYMENT' : 'SUPPLIER_PAYMENT',
      amount_etb: amount,
      note: input.note.trim(),
      sale_id: null,
      created_at: now,
    });
    if (shift && movementId) {
      await db.movements.add({
        id: movementId,
        shift_id: shift.id,
        direction: party.party_type === 'CUSTOMER' ? 'IN' : 'OUT',
        channel: input.method === 'CASH' ? 'CASH' : 'MOBILE',
        amount_etb: amount,
        reason: party.full_name,
        created_at: now,
      });
    }
    await enqueue('PARTY_PAYMENT', {
      id: ledgerId,
      party_id: party.id,
      party_type: party.party_type,
      amount_etb: amount,
      method: input.method,
      note: input.note.trim(),
      shift_id: shift?.id ?? null,
      movement_id: movementId,
      created_at: now,
    });
  });
}

export async function saveExpense(
  input: { category: string; amount_etb: number; note: string; from_drawer: boolean },
  actor: User,
): Promise<void> {
  if (!can(actor.role, 'expenses')) throw new AppError('FORBIDDEN');
  const amount = round2(input.amount_etb);
  if (amount <= 0) throw new AppError('AMOUNT');
  const shift = input.from_drawer ? await openShiftFor(actor.id) : null;
  if (input.from_drawer && !shift) throw new AppError('NO_SHIFT');
  const now = nowIso();
  const expense: Expense = {
    id: uid(),
    category: input.category.trim() || 'Other',
    amount_etb: amount,
    note: input.note.trim(),
    created_by: actor.id,
    created_at: now,
  };
  const movementId = shift ? uid() : null;
  await db.transaction('rw', [db.expenses, db.movements, db.sync_queue], async () => {
    await db.expenses.add(expense);
    if (shift && movementId) {
      await db.movements.add({
        id: movementId,
        shift_id: shift.id,
        direction: 'OUT',
        channel: 'CASH',
        amount_etb: amount,
        reason: expense.category,
        created_at: now,
      });
    }
    await enqueue('EXPENSE_CREATE', { expense, movement_id: movementId, shift_id: shift?.id ?? null });
  });
}

export async function savePayroll(
  input: { user_id: string; period: string; amount_etb: number; note: string },
  actor: User,
): Promise<void> {
  if (!can(actor.role, 'staff')) throw new AppError('FORBIDDEN');
  const amount = round2(input.amount_etb);
  if (amount <= 0 || !input.period.trim()) throw new AppError('AMOUNT');
  const staff = await db.users.get(input.user_id);
  if (!staff) throw new AppError('NOT_FOUND');
  const row: Payroll = {
    id: uid(),
    user_id: staff.id,
    period: input.period.trim(),
    amount_etb: amount,
    note: input.note.trim(),
    paid_at: nowIso(),
    created_by: actor.id,
  };
  await db.transaction('rw', [db.payroll, db.sync_queue], async () => {
    await db.payroll.add(row);
    await enqueue('PAYROLL_CREATE', row);
  });
}

export async function saveUser(
  input: { id?: string; username: string; full_name: string; role: Role; pin?: string; phone: string; active: boolean },
  actor: User,
): Promise<User> {
  const existing = input.id ? await db.users.get(input.id) : undefined;
  const self = existing?.id === actor.id;
  if (!can(actor.role, 'staff') && !self) throw new AppError('FORBIDDEN');
  const username = (can(actor.role, 'staff') ? input.username : existing?.username ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,20}$/.test(username)) throw new AppError('REQUIRED');
  const dup = await db.users.where('username').equals(username).first();
  if (dup && dup.id !== existing?.id) throw new AppError('DUPLICATE');
  let pinHash = existing?.pin_hash ?? '';
  if (input.pin) {
    if (!/^\d{4,8}$/.test(input.pin)) throw new AppError('PIN_SHORT');
    pinHash = await sha256(input.pin);
  }
  if (!pinHash) throw new AppError('PIN_SHORT');
  const next: User = {
    id: existing?.id ?? uid(),
    username,
    full_name: (can(actor.role, 'staff') ? input.full_name : existing?.full_name ?? '').trim() || username,
    role: can(actor.role, 'staff') ? input.role : existing!.role,
    pin_hash: pinHash,
    phone: can(actor.role, 'staff') ? input.phone.trim() : (existing?.phone ?? ''),
    active: can(actor.role, 'staff') ? input.active : (existing?.active ?? true),
    updated_at: nowIso(),
  };
  if (existing?.role === 'OWNER' && (!next.active || next.role !== 'OWNER')) {
    const others = await db.users.filter((user) => user.role === 'OWNER' && user.active && user.id !== existing.id).count();
    if (others === 0) throw new AppError('FORBIDDEN');
  }
  await db.transaction('rw', [db.users, db.sync_queue], async () => {
    await db.users.put(next);
    await enqueue('USER_UPSERT', next);
  });
  return next;
}

export async function openShift(floatEtb: number, actor: User) {
  if (!can(actor.role, 'shifts')) throw new AppError('FORBIDDEN');
  const existing = await openShiftFor(actor.id);
  if (existing) throw new AppError('SHIFT_OPEN');
  const now = nowIso();
  const shift = {
    id: uid(),
    cashier_id: actor.id,
    opening_float_etb: round2(Math.max(0, floatEtb)),
    status: 'OPEN' as const,
    opened_at: now,
    closed_at: null,
    updated_at: now,
  };
  await db.transaction('rw', [db.shifts, db.sync_queue], async () => {
    await db.shifts.add(shift);
    await enqueue('SHIFT_OPEN', shift);
  });
  return shift;
}

export async function closeShift(
  input: { shift_id: string; counted_cash_etb: number; counted_mobile_money_etb: number; note: string },
  actor: User,
) {
  const shift = await db.shifts.get(input.shift_id);
  if (!shift || shift.status !== 'OPEN') throw new AppError('NOT_FOUND');
  if (shift.cashier_id !== actor.id && actor.role === 'CASHIER') throw new AppError('FORBIDDEN');
  const sales = await db.sales.where('shift_id').equals(shift.id).toArray();
  const movements = await db.movements.where('shift_id').equals(shift.id).toArray();
  const expected = expectedTenders(sales, movements, shift.opening_float_etb);
  const countedCash = round2(Math.max(0, input.counted_cash_etb));
  const countedMobile = round2(Math.max(0, input.counted_mobile_money_etb));
  const now = nowIso();
  const report = {
    id: uid(),
    shift_id: shift.id,
    cashier_id: shift.cashier_id,
    expected_cash_etb: expected.cash,
    counted_cash_etb: countedCash,
    expected_mobile_money_etb: expected.mobile,
    counted_mobile_money_etb: countedMobile,
    variance_etb: varianceOf(expected.cash, countedCash, expected.mobile, countedMobile),
    note: input.note.trim(),
    closed_at: now,
  };
  const closed = { ...shift, status: 'CLOSED' as const, closed_at: now, updated_at: now };
  await db.transaction('rw', [db.shifts, db.z_reports, db.sync_queue], async () => {
    await db.shifts.put(closed);
    await db.z_reports.add(report);
    await enqueue('SHIFT_CLOSE', {
      shift_id: shift.id,
      counted_cash_etb: countedCash,
      counted_mobile_money_etb: countedMobile,
      note: report.note,
      report_id: report.id,
      closed_at: now,
    });
  });
  return report;
}

export async function setBusinessName(name: string): Promise<void> {
  await db.settings.put({ key: 'business_name', value: name.trim() || 'Hamda BMS' });
}

export async function retryFailed(): Promise<void> {
  await db.sync_queue.where('status').equals('ERROR').modify({ status: 'PENDING', error: '' });
}

export async function resetLocal(): Promise<void> {
  await db.delete();
  window.location.reload();
}

export async function dumpLocal() {
  const [users, products, parties, sales, sale_items, ledger, shifts, z_reports, movements, expenses, payroll] = await Promise.all([
    db.users.toArray(),
    db.products.toArray(),
    db.parties.toArray(),
    db.sales.toArray(),
    db.sale_items.toArray(),
    db.ledger.toArray(),
    db.shifts.toArray(),
    db.z_reports.toArray(),
    db.movements.toArray(),
    db.expenses.toArray(),
    db.payroll.toArray(),
  ]);
  return { exported_at: nowIso(), currency: 'ETB', users: users.map((user) => ({
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    phone: user.phone,
    active: user.active,
  })), products, parties, sales, sale_items, ledger, shifts, z_reports, movements, expenses, payroll };
}
