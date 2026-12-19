export type Role = 'OWNER' | 'MANAGER' | 'CASHIER';
export type PaymentMethod = 'CASH' | 'TELEBIRR' | 'EBIRR' | 'CBE_BIRR' | 'CREDIT' | 'SPLIT';
export type TenderChannel = 'CASH' | 'TELEBIRR' | 'EBIRR' | 'CBE_BIRR';
export type PartyType = 'CUSTOMER' | 'SUPPLIER';
export type PriceTier = 'RETAIL' | 'WHOLESALE';
export type LedgerKind = 'OPENING' | 'SALE_CREDIT' | 'CUSTOMER_PAYMENT' | 'SUPPLY_CREDIT' | 'SUPPLIER_PAYMENT';
export type ShiftStatus = 'OPEN' | 'CLOSED';
export type QueueStatus = 'PENDING' | 'SYNCED' | 'ERROR';

export interface PaymentBreakdown {
  cash: number;
  telebirr: number;
  ebirr: number;
  cbe_birr: number;
  credit: number;
}

export interface User {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  pin_hash: string;
  phone: string;
  active: boolean;
  updated_at: string;
}

export interface Product {
  id: string;
  sku_barcode: string;
  name: string;
  category: string;
  buying_price_etb: number;
  retail_price_etb: number;
  wholesale_price_etb: number | null;
  wholesale_min_qty: number;
  stock_qty: number;
  low_stock_threshold: number;
  active: boolean;
  updated_at: string;
}

export interface Party {
  id: string;
  party_type: PartyType;
  full_name: string;
  phone_whatsapp: string;
  balance_etb: number;
  updated_at: string;
}

export interface Sale {
  id: string;
  receipt_number: string;
  customer_id: string | null;
  cashier_id: string;
  shift_id: string | null;
  subtotal_etb: number;
  discount_etb: number;
  total_etb: number;
  total_cost_etb: number;
  net_profit_etb: number;
  payment_method: PaymentMethod;
  payment_breakdown: PaymentBreakdown;
  sync_status: 'PENDING' | 'SYNCED';
  created_at: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string;
  product_name: string;
  qty: number;
  unit_price_sold_etb: number;
  unit_cost_at_sale_etb: number;
  line_total_etb: number;
  line_profit_etb: number;
  price_tier: PriceTier;
}

export interface LedgerEntry {
  id: string;
  party_id: string;
  kind: LedgerKind;
  amount_etb: number;
  note: string;
  sale_id: string | null;
  created_at: string;
}

export interface Shift {
  id: string;
  cashier_id: string;
  opening_float_etb: number;
  status: ShiftStatus;
  opened_at: string;
  closed_at: string | null;
  updated_at: string;
}

export interface ZReport {
  id: string;
  shift_id: string;
  cashier_id: string;
  expected_cash_etb: number;
  counted_cash_etb: number;
  expected_mobile_money_etb: number;
  counted_mobile_money_etb: number;
  variance_etb: number;
  note: string;
  closed_at: string;
}

export interface CashMovement {
  id: string;
  shift_id: string | null;
  direction: 'IN' | 'OUT';
  channel: 'CASH' | 'MOBILE';
  amount_etb: number;
  reason: string;
  created_at: string;
}

export interface Expense {
  id: string;
  category: string;
  amount_etb: number;
  note: string;
  created_by: string;
  created_at: string;
}

export interface Payroll {
  id: string;
  user_id: string;
  period: string;
  amount_etb: number;
  note: string;
  paid_at: string;
  created_by: string;
}

export interface StockDelta {
  product_id: string;
  delta: number;
  unit_cost_etb?: number | null;
  supplier_id?: string | null;
  credit_amount_etb?: number;
  ledger_id?: string | null;
  note?: string;
}

export interface PartyPayment {
  id: string;
  party_id: string;
  party_type: PartyType;
  amount_etb: number;
  method: TenderChannel;
  note: string;
  shift_id: string | null;
  movement_id?: string | null;
  created_at: string;
}

export type SyncOp =
  | 'PRODUCT_UPSERT'
  | 'STOCK_DELTA'
  | 'SALE_CREATE'
  | 'PARTY_UPSERT'
  | 'PARTY_PAYMENT'
  | 'EXPENSE_CREATE'
  | 'USER_UPSERT'
  | 'PAYROLL_CREATE'
  | 'SHIFT_OPEN'
  | 'SHIFT_CLOSE';

export interface SyncEvent {
  id: string;
  created_at: string;
  op: SyncOp;
  payload: unknown;
  status: QueueStatus;
  error?: string;
}

export interface Setting {
  key: string;
  value: string;
}

export interface SaleCreatePayload {
  sale: Sale;
  items: SaleItem[];
  credit_ledger_id?: string | null;
}

export interface ShiftClosePayload {
  shift_id: string;
  counted_cash_etb: number;
  counted_mobile_money_etb: number;
  note: string;
  report_id: string;
  closed_at: string;
}

export const EMPTY_BREAKDOWN = (): PaymentBreakdown => ({
  cash: 0,
  telebirr: 0,
  ebirr: 0,
  cbe_birr: 0,
  credit: 0,
});
