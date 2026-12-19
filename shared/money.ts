export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function parseMoney(value: string | number): number {
  if (typeof value === 'number') return round2(value);
  const n = Number(String(value).replace(/,/g, '').trim());
  if (!Number.isFinite(n)) return 0;
  return round2(n);
}

export function formatEtb(amount: number): string {
  const negative = amount < 0;
  const [whole, frac] = Math.abs(round2(amount)).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}.${frac}`;
}

export function unitProfit(selling: number, buying: number): number {
  return round2(selling - buying);
}

export function marginPct(selling: number, buying: number): number {
  if (selling <= 0) return 0;
  return round2(((selling - buying) / selling) * 100);
}

export function sameMoney(a: number, b: number): boolean {
  return Math.abs(round2(a) - round2(b)) < 0.02;
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const n = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? n : (n & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function productId(sku: string): string {
  return `00000000-0000-4000-8000-${sku.padStart(12, '0')}`;
}
