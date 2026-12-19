import Dexie, { type Table } from 'dexie';
import type { CashMovement, Expense, LedgerEntry, Party, Payroll, Product, Sale, SaleItem, Setting, Shift, SyncEvent, User, ZReport } from '@shared/types';

export class BmsDB extends Dexie {
  users!: Table<User, string>;
  products!: Table<Product, string>;
  parties!: Table<Party, string>;
  sales!: Table<Sale, string>;
  sale_items!: Table<SaleItem, string>;
  ledger!: Table<LedgerEntry, string>;
  shifts!: Table<Shift, string>;
  z_reports!: Table<ZReport, string>;
  movements!: Table<CashMovement, string>;
  expenses!: Table<Expense, string>;
  payroll!: Table<Payroll, string>;
  sync_queue!: Table<SyncEvent, string>;
  settings!: Table<Setting, string>;

  constructor() {
    super('hamda_bms');
    this.version(1).stores({
      users: 'id, username, role',
      products: 'id, sku_barcode, name, category, updated_at',
      parties: 'id, party_type, full_name',
      sales: 'id, receipt_number, customer_id, cashier_id, shift_id, created_at',
      sale_items: 'id, sale_id, product_id',
      ledger: 'id, party_id, sale_id, created_at',
      shifts: 'id, cashier_id, status, opened_at, [cashier_id+status]',
      z_reports: 'id, shift_id, cashier_id, closed_at',
      movements: 'id, shift_id, created_at',
      expenses: 'id, created_at, category',
      payroll: 'id, user_id, period',
      sync_queue: 'id, status, created_at, op',
      settings: 'key',
    });
  }
}

export const db = new BmsDB();

let seedPromise: Promise<void> | null = null;

export function seedIfEmpty(run: () => Promise<void>): Promise<void> {
  if (!seedPromise) {
    seedPromise = run().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}
