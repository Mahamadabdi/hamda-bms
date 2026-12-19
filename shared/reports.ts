import { round2 } from './money';
import type { Expense, Party, PaymentBreakdown, Product, Sale, SaleItem } from './types';

export type RangePreset = 'today' | '7' | '30';

export function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function rangeStart(preset: RangePreset, now = new Date()): Date {
  const start = startOfDay(now);
  if (preset === '7') start.setDate(start.getDate() - 6);
  if (preset === '30') start.setDate(start.getDate() - 29);
  return start;
}

export function dayKey(iso: string): string {
  const date = new Date(iso);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function eachDayKey(from: Date, to: Date): string[] {
  const keys: string[] = [];
  const cursor = startOfDay(from);
  const end = startOfDay(to);
  while (cursor.getTime() <= end.getTime()) {
    keys.push(dayKey(cursor.toISOString()));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

export interface DayPoint {
  key: string;
  revenue: number;
  profit: number;
}

export interface TopProduct {
  product_id: string;
  name: string;
  qty: number;
  revenue: number;
  profit: number;
}

export interface ShopSummary {
  revenue: number;
  profit: number;
  expenses: number;
  net: number;
  salesCount: number;
  avgTicket: number;
  inventoryCost: number;
  inventoryRetail: number;
  creditOutstanding: number;
  supplierDebt: number;
  byDay: DayPoint[];
  byMethod: { key: keyof PaymentBreakdown; amount: number }[];
  topProducts: TopProduct[];
  lowStock: Product[];
}

export function summarize(input: {
  sales: Sale[];
  items: SaleItem[];
  expenses: Expense[];
  products: Product[];
  parties: Party[];
  from: Date;
  to?: Date;
}): ShopSummary {
  const to = input.to ?? new Date();
  const fromMs = input.from.getTime();
  const toMs = to.getTime();
  const sales = input.sales.filter((sale) => {
    const t = new Date(sale.created_at).getTime();
    return t >= fromMs && t <= toMs;
  });
  const saleIds = new Set(sales.map((sale) => sale.id));
  const expenses = input.expenses.filter((expense) => {
    const t = new Date(expense.created_at).getTime();
    return t >= fromMs && t <= toMs;
  });

  const revenue = round2(sales.reduce((sum, sale) => sum + sale.total_etb, 0));
  const profit = round2(sales.reduce((sum, sale) => sum + sale.net_profit_etb, 0));
  const expenseTotal = round2(expenses.reduce((sum, expense) => sum + expense.amount_etb, 0));
  const methods: Record<keyof PaymentBreakdown, number> = { cash: 0, telebirr: 0, ebirr: 0, cbe_birr: 0, credit: 0 };
  for (const sale of sales) {
    for (const key of Object.keys(methods) as (keyof PaymentBreakdown)[]) {
      methods[key] = round2(methods[key] + (sale.payment_breakdown[key] || 0));
    }
  }

  const dayMap = new Map<string, DayPoint>();
  for (const key of eachDayKey(input.from, to)) dayMap.set(key, { key, revenue: 0, profit: 0 });
  for (const sale of sales) {
    const key = dayKey(sale.created_at);
    const point = dayMap.get(key) ?? { key, revenue: 0, profit: 0 };
    point.revenue = round2(point.revenue + sale.total_etb);
    point.profit = round2(point.profit + sale.net_profit_etb);
    dayMap.set(key, point);
  }

  const tops = new Map<string, TopProduct>();
  for (const item of input.items) {
    if (!saleIds.has(item.sale_id)) continue;
    const row = tops.get(item.product_id) ?? { product_id: item.product_id, name: item.product_name, qty: 0, revenue: 0, profit: 0 };
    row.qty += item.qty;
    row.revenue = round2(row.revenue + item.line_total_etb);
    row.profit = round2(row.profit + item.line_profit_etb);
    tops.set(item.product_id, row);
  }

  const active = input.products.filter((product) => product.active);
  return {
    revenue,
    profit,
    expenses: expenseTotal,
    net: round2(profit - expenseTotal),
    salesCount: sales.length,
    avgTicket: sales.length ? round2(revenue / sales.length) : 0,
    inventoryCost: round2(active.reduce((sum, product) => sum + product.stock_qty * product.buying_price_etb, 0)),
    inventoryRetail: round2(active.reduce((sum, product) => sum + product.stock_qty * product.retail_price_etb, 0)),
    creditOutstanding: round2(
      input.parties.filter((party) => party.party_type === 'CUSTOMER' && party.balance_etb > 0).reduce((sum, party) => sum + party.balance_etb, 0),
    ),
    supplierDebt: round2(
      input.parties.filter((party) => party.party_type === 'SUPPLIER' && party.balance_etb > 0).reduce((sum, party) => sum + party.balance_etb, 0),
    ),
    byDay: [...dayMap.values()],
    byMethod: (Object.keys(methods) as (keyof PaymentBreakdown)[]).map((key) => ({ key, amount: methods[key] })),
    topProducts: [...tops.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    lowStock: active.filter((product) => product.stock_qty <= product.low_stock_threshold).sort((a, b) => a.stock_qty - b.stock_qty),
  };
}
