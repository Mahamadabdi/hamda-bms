import { round2, sameMoney } from './money';
import { EMPTY_BREAKDOWN, type PaymentBreakdown, type PaymentMethod, type PriceTier, type Product } from './types';

export interface PricedLineInput {
  product_id: string;
  name: string;
  qty: number;
  unit_price: number;
  unit_cost: number;
  tier: PriceTier;
}

export interface PricedLine extends PricedLineInput {
  gross_etb: number;
  discount_share_etb: number;
  line_total_etb: number;
  unit_price_sold_etb: number;
  line_profit_etb: number;
  below_cost: boolean;
}

export interface PricedCart {
  lines: PricedLine[];
  subtotal: number;
  discount: number;
  total: number;
  totalCost: number;
  profit: number;
  belowCost: boolean;
}

export function resolveUnitPrice(product: Pick<Product, 'retail_price_etb' | 'wholesale_price_etb' | 'wholesale_min_qty'>, qty: number): {
  price: number;
  tier: PriceTier;
} {
  if (product.wholesale_price_etb != null && qty >= product.wholesale_min_qty) {
    return { price: round2(product.wholesale_price_etb), tier: 'WHOLESALE' };
  }
  return { price: round2(product.retail_price_etb), tier: 'RETAIL' };
}

export function priceCart(lines: PricedLineInput[], discountInput: number): PricedCart {
  const subtotal = round2(lines.reduce((sum, line) => sum + line.qty * line.unit_price, 0));
  const discount = round2(Math.min(Math.max(0, discountInput), subtotal));
  let allocated = 0;
  const priced = lines.map((line, index) => {
    const gross = round2(line.qty * line.unit_price);
    let share = 0;
    if (discount > 0 && subtotal > 0) {
      if (index === lines.length - 1) share = round2(discount - allocated);
      else {
        share = round2((discount * gross) / subtotal);
        allocated = round2(allocated + share);
      }
    }
    const lineTotal = round2(gross - share);
    const unitSold = line.qty > 0 ? round2(lineTotal / line.qty) : 0;
    const costTotal = round2(line.unit_cost * line.qty);
    const lineProfit = round2(lineTotal - costTotal);
    const below = unitSold + 0.001 < line.unit_cost;
    return {
      ...line,
      gross_etb: gross,
      discount_share_etb: share,
      line_total_etb: lineTotal,
      unit_price_sold_etb: unitSold,
      line_profit_etb: lineProfit,
      below_cost: below,
    };
  });
  const total = round2(priced.reduce((sum, line) => sum + line.line_total_etb, 0));
  const totalCost = round2(priced.reduce((sum, line) => sum + line.unit_cost * line.qty, 0));
  return {
    lines: priced,
    subtotal,
    discount,
    total,
    totalCost,
    profit: round2(total - totalCost),
    belowCost: priced.some((line) => line.below_cost),
  };
}

export function breakdownTotal(breakdown: PaymentBreakdown): number {
  return round2(
    (breakdown.cash || 0) +
      (breakdown.telebirr || 0) +
      (breakdown.ebirr || 0) +
      (breakdown.cbe_birr || 0) +
      (breakdown.credit || 0),
  );
}

export function paymentsMatch(total: number, breakdown: PaymentBreakdown): boolean {
  return sameMoney(breakdownTotal(breakdown), total);
}

export function methodOf(breakdown: PaymentBreakdown): PaymentMethod {
  const parts = (
    [
      ['cash', 'CASH'],
      ['telebirr', 'TELEBIRR'],
      ['ebirr', 'EBIRR'],
      ['cbe_birr', 'CBE_BIRR'],
      ['credit', 'CREDIT'],
    ] as const
  ).filter(([key]) => (breakdown[key] || 0) > 0);
  if (parts.length === 0) return 'CASH';
  if (parts.length > 1) return 'SPLIT';
  return parts[0][1];
}

export function blankBreakdown(): PaymentBreakdown {
  return EMPTY_BREAKDOWN();
}
