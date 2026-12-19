import { productId, round2 } from './money';
import { blankBreakdown, methodOf, priceCart, resolveUnitPrice } from './pricing';
import type {
  Expense,
  LedgerEntry,
  Party,
  PaymentBreakdown,
  Payroll,
  Product,
  Sale,
  SaleItem,
  User,
} from './types';

export interface SeedData {
  users: User[];
  products: Product[];
  parties: Party[];
  sales: Sale[];
  sale_items: SaleItem[];
  ledger: LedgerEntry[];
  expenses: Expense[];
  payroll: Payroll[];
}

const USERS = {
  owner: '00000000-0000-4000-8000-0000000000a1',
  manager: '00000000-0000-4000-8000-0000000000a2',
  cashier: '00000000-0000-4000-8000-0000000000a3',
};

const PARTIES = {
  abebe: '00000000-0000-4000-8000-000000000c01',
  fatima: '00000000-0000-4000-8000-000000000c02',
  kebede: '00000000-0000-4000-8000-000000000c03',
  merkato: '00000000-0000-4000-8000-000000000c04',
};

function daysAgo(now: Date, days: number, hour: number): string {
  const date = new Date(now);
  date.setDate(date.getDate() - days);
  date.setHours(hour, 15, 0, 0);
  return date.toISOString();
}

function previousPeriod(now: Date): string {
  const month = now.getMonth();
  if (month === 0) return `${now.getFullYear() - 1}-12`;
  return `${now.getFullYear()}-${String(month).padStart(2, '0')}`;
}

interface CatalogRow {
  sku: string;
  name: string;
  category: string;
  buying: number;
  retail: number;
  wholesale: number | null;
  min: number;
  stock: number;
  low: number;
}

const CATALOG: CatalogRow[] = [
  { sku: '1001001', name: 'Buna 500g', category: 'Grocery', buying: 280, retail: 420, wholesale: 390, min: 6, stock: 18, low: 6 },
  { sku: '1001002', name: 'Sugar 1kg', category: 'Grocery', buying: 72, retail: 98, wholesale: 90, min: 10, stock: 40, low: 12 },
  { sku: '1001003', name: 'Cooking oil 1L', category: 'Grocery', buying: 185, retail: 260, wholesale: 240, min: 6, stock: 16, low: 6 },
  { sku: '1001004', name: 'Teff flour 1kg', category: 'Grocery', buying: 92, retail: 135, wholesale: null, min: 10, stock: 22, low: 8 },
  { sku: '1001005', name: 'Rice 1kg', category: 'Grocery', buying: 78, retail: 120, wholesale: 110, min: 10, stock: 30, low: 8 },
  { sku: '1001006', name: 'Macaroni 400g', category: 'Grocery', buying: 42, retail: 68, wholesale: null, min: 10, stock: 25, low: 8 },
  { sku: '1002001', name: 'Berbere 200g', category: 'Spices', buying: 55, retail: 90, wholesale: 80, min: 8, stock: 14, low: 5 },
  { sku: '1002002', name: 'Shiro 500g', category: 'Spices', buying: 68, retail: 110, wholesale: null, min: 10, stock: 12, low: 5 },
  { sku: '1003001', name: 'Bottled water 1L', category: 'Beverages', buying: 12, retail: 22, wholesale: 18, min: 12, stock: 48, low: 12 },
  { sku: '1003002', name: 'Soft drink', category: 'Beverages', buying: 22, retail: 40, wholesale: 34, min: 12, stock: 36, low: 12 },
  { sku: '1003003', name: 'Milk 1L', category: 'Dairy', buying: 54, retail: 82, wholesale: null, min: 10, stock: 10, low: 6 },
  { sku: '1003004', name: 'Bread loaf', category: 'Grocery', buying: 18, retail: 30, wholesale: null, min: 10, stock: 8, low: 6 },
  { sku: '1004001', name: 'Laundry soap', category: 'Household', buying: 28, retail: 48, wholesale: 42, min: 12, stock: 20, low: 8 },
  { sku: '1004002', name: 'Onion 1kg', category: 'Grocery', buying: 32, retail: 55, wholesale: null, min: 10, stock: 3, low: 8 },
  { sku: '1004003', name: 'Tomato 1kg', category: 'Grocery', buying: 28, retail: 50, wholesale: null, min: 10, stock: 2, low: 8 },
];

interface Draft {
  n: number;
  days: number;
  hour: number;
  customer?: string;
  lines: { sku: string; qty: number }[];
  fill?: keyof PaymentBreakdown;
  splitCash?: number;
}

const DRAFTS: Draft[] = [
  { n: 1, days: 6, hour: 9, lines: [{ sku: '1001001', qty: 2 }, { sku: '1001003', qty: 1 }], fill: 'cash' },
  { n: 2, days: 5, hour: 11, customer: PARTIES.fatima, lines: [{ sku: '1001002', qty: 3 }, { sku: '1004001', qty: 2 }], fill: 'telebirr' },
  { n: 3, days: 4, hour: 16, lines: [{ sku: '1003001', qty: 12 }], splitCash: 100 },
  { n: 4, days: 3, hour: 13, customer: PARTIES.abebe, lines: [{ sku: '1002001', qty: 1 }, { sku: '1002002', qty: 2 }], fill: 'credit' },
  { n: 5, days: 2, hour: 10, lines: [{ sku: '1001005', qty: 4 }, { sku: '1001006', qty: 2 }], fill: 'ebirr' },
  { n: 6, days: 1, hour: 15, customer: PARTIES.kebede, lines: [{ sku: '1001002', qty: 10 }, { sku: '1001003', qty: 1 }], fill: 'credit' },
  { n: 7, days: 0, hour: 8, lines: [{ sku: '1003003', qty: 1 }, { sku: '1003004', qty: 2 }], fill: 'cbe_birr' },
];

export function buildSeed(opts: { hashPin: (pin: string) => string; now?: Date }): SeedData {
  const now = opts.now ?? new Date();
  const stamp = now.toISOString();
  const products: Product[] = CATALOG.map((row) => ({
    id: productId(row.sku),
    sku_barcode: row.sku,
    name: row.name,
    category: row.category,
    buying_price_etb: row.buying,
    retail_price_etb: row.retail,
    wholesale_price_etb: row.wholesale,
    wholesale_min_qty: row.min,
    stock_qty: row.stock,
    low_stock_threshold: row.low,
    active: true,
    updated_at: stamp,
  }));
  const bySku = new Map(products.map((product) => [product.sku_barcode, product]));

  const parties: Party[] = [
    { id: PARTIES.abebe, party_type: 'CUSTOMER', full_name: 'Abebe Bekele', phone_whatsapp: '251911223344', balance_etb: 0, updated_at: stamp },
    { id: PARTIES.fatima, party_type: 'CUSTOMER', full_name: 'Fatima Ali', phone_whatsapp: '251922334455', balance_etb: 0, updated_at: stamp },
    { id: PARTIES.kebede, party_type: 'CUSTOMER', full_name: 'Kebede Worku', phone_whatsapp: '251933445566', balance_etb: 0, updated_at: stamp },
    { id: PARTIES.merkato, party_type: 'SUPPLIER', full_name: 'Merkato Wholesale', phone_whatsapp: '251911000221', balance_etb: 5400, updated_at: stamp },
  ];

  const sales: Sale[] = [];
  const saleItems: SaleItem[] = [];
  const ledger: LedgerEntry[] = [
    {
      id: '00000000-0000-4000-8000-00000000d001',
      party_id: PARTIES.merkato,
      kind: 'OPENING',
      amount_etb: 5400,
      note: 'Opening balance',
      sale_id: null,
      created_at: daysAgo(now, 20, 9),
    },
  ];

  for (const draft of DRAFTS) {
    const inputs = draft.lines.map((line) => {
      const product = bySku.get(line.sku);
      if (!product) throw new Error(`Missing catalog sku ${line.sku}`);
      const resolved = resolveUnitPrice(product, line.qty);
      return {
        product_id: product.id,
        name: product.name,
        qty: line.qty,
        unit_price: resolved.price,
        unit_cost: product.buying_price_etb,
        tier: resolved.tier,
      };
    });
    const priced = priceCart(inputs, 0);
    const breakdown = blankBreakdown();
    if (draft.splitCash != null) {
      breakdown.cash = draft.splitCash;
      breakdown.telebirr = round2(priced.total - draft.splitCash);
    } else if (draft.fill) {
      breakdown[draft.fill] = priced.total;
    }
    const created = daysAgo(now, draft.days, draft.hour);
    sales.push({
      id: `00000000-0000-4000-8000-${String(9000 + draft.n).padStart(12, '0')}`,
      receipt_number: `HM-10${String(draft.n).padStart(2, '0')}`,
      customer_id: draft.customer ?? null,
      cashier_id: USERS.cashier,
      shift_id: null,
      subtotal_etb: priced.subtotal,
      discount_etb: priced.discount,
      total_etb: priced.total,
      total_cost_etb: priced.totalCost,
      net_profit_etb: priced.profit,
      payment_method: methodOf(breakdown),
      payment_breakdown: breakdown,
      sync_status: 'SYNCED',
      created_at: created,
    });
    priced.lines.forEach((line, index) => {
      saleItems.push({
        id: `00000000-0000-4000-8000-${String(8000 + draft.n * 10 + index).padStart(12, '0')}`,
        sale_id: sales[sales.length - 1].id,
        product_id: line.product_id,
        product_name: line.name,
        qty: line.qty,
        unit_price_sold_etb: line.unit_price_sold_etb,
        unit_cost_at_sale_etb: line.unit_cost,
        line_total_etb: line.line_total_etb,
        line_profit_etb: line.line_profit_etb,
        price_tier: line.tier,
      });
    });
    if ((breakdown.credit || 0) > 0 && draft.customer) {
      const party = parties.find((row) => row.id === draft.customer);
      if (party) party.balance_etb = round2(party.balance_etb + breakdown.credit);
      ledger.push({
        id: `00000000-0000-4000-8000-00000000e00${draft.n}`,
        party_id: draft.customer,
        kind: 'SALE_CREDIT',
        amount_etb: breakdown.credit,
        note: sales[sales.length - 1].receipt_number,
        sale_id: sales[sales.length - 1].id,
        created_at: created,
      });
    }
  }

  const users: User[] = [
    { id: USERS.owner, username: 'hamda', full_name: 'Hamda Ali', role: 'OWNER', pin_hash: opts.hashPin('1234'), phone: '251911000001', active: true, updated_at: stamp },
    { id: USERS.manager, username: 'sara', full_name: 'Sara Bekele', role: 'MANAGER', pin_hash: opts.hashPin('2345'), phone: '251911000002', active: true, updated_at: stamp },
    { id: USERS.cashier, username: 'dawit', full_name: 'Dawit Tesfaye', role: 'CASHIER', pin_hash: opts.hashPin('3456'), phone: '251911000003', active: true, updated_at: stamp },
  ];

  const expenses: Expense[] = [
    { id: '00000000-0000-4000-8000-00000000f001', category: 'Rent', amount_etb: 8000, note: 'Shop rent', created_by: USERS.owner, created_at: daysAgo(now, 10, 9) },
    { id: '00000000-0000-4000-8000-00000000f002', category: 'Transport', amount_etb: 350, note: 'Merkato pickup', created_by: USERS.manager, created_at: daysAgo(now, 2, 14) },
    { id: '00000000-0000-4000-8000-00000000f003', category: 'Utilities', amount_etb: 420, note: 'Power', created_by: USERS.manager, created_at: daysAgo(now, 1, 18) },
  ];

  const payroll: Payroll[] = [
    {
      id: '00000000-0000-4000-8000-00000000f101',
      user_id: USERS.cashier,
      period: previousPeriod(now),
      amount_etb: 4500,
      note: 'Monthly wage',
      paid_at: daysAgo(now, 12, 11),
      created_by: USERS.owner,
    },
  ];

  return { users, products, parties, sales, sale_items: saleItems, ledger, expenses, payroll };
}

export const DEMO_USERS = [
  { username: 'hamda', pin: '1234', role: 'OWNER' as const },
  { username: 'sara', pin: '2345', role: 'MANAGER' as const },
  { username: 'dawit', pin: '3456', role: 'CASHIER' as const },
];
