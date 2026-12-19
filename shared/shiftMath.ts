import { round2 } from './money';
import type { CashMovement, Sale } from './types';

export function mobileOf(sale: Sale): number {
  const pay = sale.payment_breakdown;
  return round2((pay.telebirr || 0) + (pay.ebirr || 0) + (pay.cbe_birr || 0));
}

export function expectedTenders(sales: Sale[], movements: CashMovement[], openingFloat: number): { cash: number; mobile: number } {
  let cash = openingFloat;
  let mobile = 0;
  for (const sale of sales) {
    cash += sale.payment_breakdown.cash || 0;
    mobile += mobileOf(sale);
  }
  for (const movement of movements) {
    const sign = movement.direction === 'IN' ? 1 : -1;
    if (movement.channel === 'CASH') cash += sign * movement.amount_etb;
    else mobile += sign * movement.amount_etb;
  }
  return { cash: round2(cash), mobile: round2(mobile) };
}

export function varianceOf(expectedCash: number, countedCash: number, expectedMobile: number, countedMobile: number): number {
  return round2(countedCash - expectedCash + (countedMobile - expectedMobile));
}
