import { AppError } from '../shared/errors';
import { round2, sameMoney, uid } from '../shared/money';
import { can, canPush } from '../shared/permissions';
import { methodOf, paymentsMatch } from '../shared/pricing';
import { expectedTenders, varianceOf } from '../shared/shiftMath';
import type {
  CashMovement,
  Expense,
  Party,
  PartyPayment,
  Payroll,
  Product,
  Role,
  Sale,
  SaleCreatePayload,
  SaleItem,
  Shift,
  ShiftClosePayload,
  StockDelta,
  SyncOp,
  User,
  ZReport,
} from '../shared/types';
import type { Repo } from './repo';

export interface Actor {
  id: string;
  role: Role;
}

export interface IncomingEvent {
  id: string;
  created_at: string;
  op: SyncOp;
  payload: unknown;
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(n) ? round2(n) : 0;
}

function text(value: unknown, max = 150): string {
  return String(value ?? '').trim().slice(0, max);
}

function optionalMoney(value: unknown): number | null {
  if (value == null || value === '') return null;
  return num(value);
}

export async function applyEvent(repo: Repo, event: IncomingEvent, actor: Actor): Promise<void> {
  if (!event?.id || !event.op) throw new AppError('REQUIRED');
  const marked = await repo.tryMarkEvent(event.id);
  if (!marked) return;
  if (event.op === 'USER_UPSERT') {
    await applyUser(repo, event.payload as User, actor);
    return;
  }
  if (!canPush(actor.role, event.op)) throw new AppError('FORBIDDEN');
  switch (event.op) {
    case 'PRODUCT_UPSERT':
      await applyProduct(repo, event.payload as Product);
      return;
    case 'STOCK_DELTA':
      await applyStock(repo, event.payload as StockDelta, event.created_at);
      return;
    case 'SALE_CREATE':
      await applySale(repo, event.payload as SaleCreatePayload);
      return;
    case 'PARTY_UPSERT':
      await applyParty(repo, event.payload as Party, actor);
      return;
    case 'PARTY_PAYMENT':
      await applyPayment(repo, event.payload as PartyPayment);
      return;
    case 'EXPENSE_CREATE':
      await applyExpense(repo, event.payload as { expense: Expense; movement_id?: string | null; shift_id?: string | null });
      return;
    case 'PAYROLL_CREATE':
      await repo.upsert('payroll', event.payload as Payroll);
      return;
    case 'SHIFT_OPEN':
      await applyShiftOpen(repo, event.payload as Shift);
      return;
    case 'SHIFT_CLOSE':
      await applyShiftClose(repo, event.payload as ShiftClosePayload, actor);
      return;
    default:
      throw new AppError('REQUIRED');
  }
}

async function applyUser(repo: Repo, payload: User, actor: Actor): Promise<void> {
  const existing = payload?.id ? await repo.get<User>('users', payload.id) : null;
  if (actor.role !== 'OWNER') {
    if (!existing || existing.id !== actor.id) throw new AppError('FORBIDDEN');
    await repo.upsert('users', { ...existing, pin_hash: text(payload.pin_hash, 128) || existing.pin_hash, updated_at: new Date().toISOString() });
    return;
  }
  if (!can(actor.role, 'staff')) throw new AppError('FORBIDDEN');
  const username = text(payload.username, 40).toLowerCase();
  if (!/^[a-z0-9._-]{3,20}$/.test(username) || !payload.pin_hash) throw new AppError('REQUIRED');
  const users = await repo.list<User>('users');
  if (users.some((user) => user.username === username && user.id !== payload.id)) throw new AppError('DUPLICATE');
  await repo.upsert('users', {
    id: payload.id,
    username,
    full_name: text(payload.full_name, 120) || username,
    role: payload.role,
    pin_hash: payload.pin_hash,
    phone: text(payload.phone, 30),
    active: Boolean(payload.active),
    updated_at: new Date().toISOString(),
  });
}

async function applyProduct(repo: Repo, payload: Product): Promise<void> {
  if (!payload?.id || !text(payload.name)) throw new AppError('REQUIRED');
  const sku = text(payload.sku_barcode, 64);
  if (sku) {
    const products = await repo.list<Product>('products');
    if (products.some((product) => product.sku_barcode === sku && product.id !== payload.id)) throw new AppError('BARCODE');
  }
  const existing = await repo.get<Product>('products', payload.id);
  const now = new Date().toISOString();
  const next: Product = {
    id: payload.id,
    sku_barcode: sku,
    name: text(payload.name),
    category: text(payload.category, 80) || 'General',
    buying_price_etb: num(payload.buying_price_etb),
    retail_price_etb: num(payload.retail_price_etb),
    wholesale_price_etb: optionalMoney(payload.wholesale_price_etb),
    wholesale_min_qty: Math.max(1, Math.trunc(Number(payload.wholesale_min_qty) || 10)),
    stock_qty: existing ? existing.stock_qty : Math.max(0, Math.trunc(Number(payload.stock_qty) || 0)),
    low_stock_threshold: Math.max(0, Math.trunc(Number(payload.low_stock_threshold) || 0)),
    active: payload.active !== false,
    updated_at: now,
  };
  await repo.upsert('products', next as unknown as Record<string, unknown>);
}

async function applyStock(repo: Repo, payload: StockDelta, createdAt: string): Promise<void> {
  const product = await repo.get<Product>('products', payload.product_id);
  if (!product) throw new AppError('NOT_FOUND');
  const delta = Math.trunc(Number(payload.delta) || 0);
  product.stock_qty += delta;
  product.updated_at = new Date().toISOString();
  if (payload.unit_cost_etb != null && delta > 0) product.buying_price_etb = num(payload.unit_cost_etb);
  await repo.upsert('products', product as unknown as Record<string, unknown>);
  const credit = num(payload.credit_amount_etb);
  if (credit > 0 && payload.supplier_id) {
    const party = await repo.get<Party>('parties', payload.supplier_id);
    if (!party) throw new AppError('NOT_FOUND');
    party.balance_etb = round2(party.balance_etb + credit);
    party.updated_at = product.updated_at;
    await repo.upsert('parties', party as unknown as Record<string, unknown>);
    await repo.upsert('ledger', {
      id: payload.ledger_id || uid(),
      party_id: party.id,
      kind: 'SUPPLY_CREDIT',
      amount_etb: credit,
      note: text(payload.note, 200),
      sale_id: null,
      created_at: createdAt || product.updated_at,
    });
  }
}

async function applySale(repo: Repo, payload: SaleCreatePayload): Promise<void> {
  const sale = payload?.sale;
  const items = payload?.items ?? [];
  if (!sale?.id || items.length === 0) throw new AppError('EMPTY');
  if (await repo.get('sales', sale.id)) return;
  const sales = await repo.list<Sale>('sales');
  if (sales.some((row) => row.receipt_number === sale.receipt_number)) throw new AppError('DUPLICATE');
  const lineTotal = round2(items.reduce((sum, item) => sum + num(item.line_total_etb), 0));
  const cost = round2(items.reduce((sum, item) => sum + num(item.unit_cost_at_sale_etb) * item.qty, 0));
  if (!sameMoney(lineTotal, num(sale.total_etb)) || !sameMoney(num(sale.subtotal_etb) - num(sale.discount_etb), num(sale.total_etb))) {
    throw new AppError('PAYMENT');
  }
  const breakdown = {
    cash: num(sale.payment_breakdown?.cash),
    telebirr: num(sale.payment_breakdown?.telebirr),
    ebirr: num(sale.payment_breakdown?.ebirr),
    cbe_birr: num(sale.payment_breakdown?.cbe_birr),
    credit: num(sale.payment_breakdown?.credit),
  };
  if (!paymentsMatch(num(sale.total_etb), breakdown)) throw new AppError('PAYMENT');
  if (breakdown.credit > 0 && !sale.customer_id) throw new AppError('NEED_CUSTOMER');
  for (const item of items) {
    if (!item.qty || item.qty < 1) throw new AppError('STOCK');
    const product = await repo.get<Product>('products', item.product_id);
    if (!product) throw new AppError('NOT_FOUND');
    product.stock_qty -= item.qty;
    product.updated_at = new Date().toISOString();
    await repo.upsert('products', product as unknown as Record<string, unknown>);
    const row: SaleItem = {
      ...item,
      unit_price_sold_etb: num(item.unit_price_sold_etb),
      unit_cost_at_sale_etb: num(item.unit_cost_at_sale_etb),
      line_total_etb: num(item.line_total_etb),
      line_profit_etb: round2(num(item.line_total_etb) - num(item.unit_cost_at_sale_etb) * item.qty),
    };
    await repo.upsert('sale_items', row as unknown as Record<string, unknown>);
  }
  const stored: Sale = {
    ...sale,
    subtotal_etb: num(sale.subtotal_etb),
    discount_etb: num(sale.discount_etb),
    total_etb: num(sale.total_etb),
    total_cost_etb: cost,
    net_profit_etb: round2(num(sale.total_etb) - cost),
    payment_method: methodOf(breakdown),
    payment_breakdown: breakdown,
    sync_status: 'SYNCED',
  };
  await repo.upsert('sales', stored as unknown as Record<string, unknown>);
  if (breakdown.credit > 0 && sale.customer_id) {
    const party = await repo.get<Party>('parties', sale.customer_id);
    if (!party || party.party_type !== 'CUSTOMER') throw new AppError('NEED_CUSTOMER');
    party.balance_etb = round2(party.balance_etb + breakdown.credit);
    party.updated_at = new Date().toISOString();
    await repo.upsert('parties', party as unknown as Record<string, unknown>);
    await repo.upsert('ledger', {
      id: payload.credit_ledger_id || uid(),
      party_id: party.id,
      kind: 'SALE_CREDIT',
      amount_etb: breakdown.credit,
      note: sale.receipt_number,
      sale_id: sale.id,
      created_at: sale.created_at,
    });
  }
}

async function applyParty(repo: Repo, payload: Party, actor: Actor): Promise<void> {
  if (!payload?.id || !text(payload.full_name)) throw new AppError('REQUIRED');
  if (actor.role === 'CASHIER' && payload.party_type !== 'CUSTOMER') throw new AppError('FORBIDDEN');
  const existing = await repo.get<Party>('parties', payload.id);
  if (existing) {
    existing.full_name = text(payload.full_name, 120);
    existing.phone_whatsapp = text(payload.phone_whatsapp, 30);
    existing.updated_at = new Date().toISOString();
    await repo.upsert('parties', existing as unknown as Record<string, unknown>);
    return;
  }
  await repo.upsert('parties', {
    id: payload.id,
    party_type: payload.party_type,
    full_name: text(payload.full_name, 120),
    phone_whatsapp: text(payload.phone_whatsapp, 30),
    balance_etb: actor.role === 'CASHIER' ? 0 : num(payload.balance_etb),
    updated_at: new Date().toISOString(),
  });
}

async function applyPayment(repo: Repo, payload: PartyPayment): Promise<void> {
  const amount = num(payload.amount_etb);
  if (amount <= 0) throw new AppError('AMOUNT');
  const party = await repo.get<Party>('parties', payload.party_id);
  if (!party) throw new AppError('NOT_FOUND');
  if (payload.party_type === 'SUPPLIER' && party.party_type !== 'SUPPLIER') throw new AppError('FORBIDDEN');
  if (amount > party.balance_etb + 0.02) throw new AppError('AMOUNT');
  party.balance_etb = round2(party.balance_etb - amount);
  party.updated_at = new Date().toISOString();
  await repo.upsert('parties', party as unknown as Record<string, unknown>);
  await repo.upsert('ledger', {
    id: payload.id,
    party_id: party.id,
    kind: party.party_type === 'CUSTOMER' ? 'CUSTOMER_PAYMENT' : 'SUPPLIER_PAYMENT',
    amount_etb: amount,
    note: text(payload.note, 200),
    sale_id: null,
    created_at: payload.created_at,
  });
  if (payload.shift_id && payload.movement_id && (await repo.get('shifts', payload.shift_id))) {
    const movement: CashMovement = {
      id: payload.movement_id,
      shift_id: payload.shift_id,
      direction: party.party_type === 'CUSTOMER' ? 'IN' : 'OUT',
      channel: payload.method === 'CASH' ? 'CASH' : 'MOBILE',
      amount_etb: amount,
      reason: party.full_name,
      created_at: payload.created_at,
    };
    await repo.upsert('movements', movement as unknown as Record<string, unknown>);
  }
}

async function applyExpense(repo: Repo, payload: { expense: Expense; movement_id?: string | null; shift_id?: string | null }): Promise<void> {
  const expense = payload.expense;
  if (!expense?.id || num(expense.amount_etb) <= 0) throw new AppError('AMOUNT');
  await repo.upsert('expenses', { ...expense, amount_etb: num(expense.amount_etb), category: text(expense.category, 80) || 'Other', note: text(expense.note, 200) });
  if (payload.shift_id && payload.movement_id && (await repo.get('shifts', payload.shift_id))) {
    await repo.upsert('movements', {
      id: payload.movement_id,
      shift_id: payload.shift_id,
      direction: 'OUT',
      channel: 'CASH',
      amount_etb: num(expense.amount_etb),
      reason: text(expense.category, 80),
      created_at: expense.created_at,
    });
  }
}

async function applyShiftOpen(repo: Repo, payload: Shift): Promise<void> {
  const shifts = await repo.list<Shift>('shifts');
  if (shifts.some((shift) => shift.cashier_id === payload.cashier_id && shift.status === 'OPEN')) throw new AppError('SHIFT_OPEN');
  await repo.upsert('shifts', { ...payload, opening_float_etb: num(payload.opening_float_etb), status: 'OPEN', closed_at: null, updated_at: new Date().toISOString() });
}

async function applyShiftClose(repo: Repo, payload: ShiftClosePayload, actor: Actor): Promise<void> {
  const shift = await repo.get<Shift>('shifts', payload.shift_id);
  if (!shift || shift.status !== 'OPEN') throw new AppError('NOT_FOUND');
  if (actor.role === 'CASHIER' && shift.cashier_id !== actor.id) throw new AppError('FORBIDDEN');
  const sales = (await repo.list<Sale>('sales')).filter((sale) => sale.shift_id === shift.id);
  const movements = (await repo.list<CashMovement>('movements')).filter((move) => move.shift_id === shift.id);
  const expected = expectedTenders(sales, movements, num(shift.opening_float_etb));
  const countedCash = num(payload.counted_cash_etb);
  const countedMobile = num(payload.counted_mobile_money_etb);
  const closedAt = payload.closed_at || new Date().toISOString();
  const report: ZReport = {
    id: payload.report_id,
    shift_id: shift.id,
    cashier_id: shift.cashier_id,
    expected_cash_etb: expected.cash,
    counted_cash_etb: countedCash,
    expected_mobile_money_etb: expected.mobile,
    counted_mobile_money_etb: countedMobile,
    variance_etb: varianceOf(expected.cash, countedCash, expected.mobile, countedMobile),
    note: text(payload.note, 200),
    closed_at: closedAt,
  };
  await repo.upsert('shifts', { ...shift, status: 'CLOSED', closed_at: closedAt, updated_at: closedAt });
  await repo.upsert('z_reports', report as unknown as Record<string, unknown>);
}
