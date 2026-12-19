import { formatEtb } from '@shared/money';
import type { PaymentBreakdown, Sale, SaleItem } from '@shared/types';

export function whatsappPhone(phone?: string | null): string {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `251${digits.slice(1)}`;
  if (digits.length === 9) digits = `251${digits}`;
  return digits;
}

export function whatsappLink(phone: string | null | undefined, text: string): string {
  const digits = whatsappPhone(phone);
  const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}

export async function shareOrWhatsapp(title: string, text: string, phone?: string | null): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  window.open(whatsappLink(phone, text), '_blank', 'noopener,noreferrer');
}

export function buildReceipt(input: {
  business: string;
  sale: Sale;
  items: SaleItem[];
  cashierName: string;
  when: string;
  payLabel: (key: keyof PaymentBreakdown) => string;
  labels: { subtotal: string; discount: string; total: string; thanks: string; servedBy: string; change: string };
  change?: number;
}): string {
  const rows = [
    input.business,
    input.sale.receipt_number,
    input.when,
    `${input.labels.servedBy}: ${input.cashierName}`,
    '----------------',
  ];
  for (const item of input.items) {
    rows.push(item.product_name + (item.price_tier === 'WHOLESALE' ? ' *' : ''));
    rows.push(`  ${item.qty} x ${formatEtb(item.unit_price_sold_etb)}   ETB ${formatEtb(item.line_total_etb)}`);
  }
  rows.push('----------------');
  rows.push(`${input.labels.subtotal}: ETB ${formatEtb(input.sale.subtotal_etb)}`);
  if (input.sale.discount_etb > 0) rows.push(`${input.labels.discount}: ETB ${formatEtb(input.sale.discount_etb)}`);
  rows.push(`${input.labels.total}: ETB ${formatEtb(input.sale.total_etb)}`);
  for (const key of ['cash', 'telebirr', 'ebirr', 'cbe_birr', 'credit'] as const) {
    const amount = input.sale.payment_breakdown[key] || 0;
    if (amount > 0) rows.push(`${input.payLabel(key)}: ETB ${formatEtb(amount)}`);
  }
  if ((input.change ?? 0) > 0) rows.push(`${input.labels.change}: ETB ${formatEtb(input.change ?? 0)}`);
  rows.push('----------------');
  rows.push(input.labels.thanks);
  return rows.join('\n');
}
