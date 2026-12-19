import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { buildSeed } from '../shared/seed';
import { schemaPath } from './paths';
import type { TableName, Repo, Store } from './repo';

const SQL_TABLE: Record<TableName, string> = {
  users: 'users',
  products: 'products',
  parties: 'parties',
  sales: 'sales',
  sale_items: 'sale_items',
  ledger: 'ledger',
  shifts: 'shifts',
  z_reports: 'shift_z_reports',
  movements: 'cash_movements',
  expenses: 'expenses',
  payroll: 'payroll',
  sessions: 'sessions',
};

const COLUMNS: Record<TableName, string[]> = {
  users: ['id', 'username', 'full_name', 'role', 'pin_hash', 'phone', 'active', 'updated_at'],
  products: ['id', 'sku_barcode', 'name', 'category', 'buying_price_etb', 'retail_price_etb', 'wholesale_price_etb', 'wholesale_min_qty', 'stock_qty', 'low_stock_threshold', 'active', 'updated_at'],
  parties: ['id', 'party_type', 'full_name', 'phone_whatsapp', 'balance_etb', 'updated_at'],
  sales: ['id', 'receipt_number', 'customer_id', 'cashier_id', 'shift_id', 'subtotal_etb', 'discount_etb', 'total_etb', 'total_cost_etb', 'net_profit_etb', 'payment_method', 'payment_breakdown', 'sync_status', 'created_at'],
  sale_items: ['id', 'sale_id', 'product_id', 'product_name', 'qty', 'unit_price_sold_etb', 'unit_cost_at_sale_etb', 'line_total_etb', 'line_profit_etb', 'price_tier'],
  ledger: ['id', 'party_id', 'kind', 'amount_etb', 'note', 'sale_id', 'created_at'],
  shifts: ['id', 'cashier_id', 'opening_float_etb', 'status', 'opened_at', 'closed_at', 'updated_at'],
  z_reports: ['id', 'shift_id', 'cashier_id', 'expected_cash_etb', 'counted_cash_etb', 'expected_mobile_money_etb', 'counted_mobile_money_etb', 'variance_etb', 'note', 'closed_at'],
  movements: ['id', 'shift_id', 'direction', 'channel', 'amount_etb', 'reason', 'created_at'],
  expenses: ['id', 'category', 'amount_etb', 'note', 'created_by', 'created_at'],
  payroll: ['id', 'user_id', 'period', 'amount_etb', 'note', 'paid_at', 'created_by'],
  sessions: ['id', 'user_id', 'created_at'],
};

function iso(value: unknown): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function money(value: unknown): number {
  return Math.round((Number(value ?? 0) + Number.EPSILON) * 100) / 100;
}

function mapRow(table: TableName, row: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...row };
  for (const key of Object.keys(copy)) {
    if (copy[key] instanceof Date) copy[key] = iso(copy[key]);
    if (typeof copy[key] === 'string' && /_etb$/.test(key)) copy[key] = money(copy[key]);
  }
  if (table === 'products') {
    copy.sku_barcode = copy.sku_barcode ?? '';
    copy.buying_price_etb = money(copy.buying_price_etb);
    copy.retail_price_etb = money(copy.retail_price_etb);
    copy.wholesale_price_etb = copy.wholesale_price_etb == null ? null : money(copy.wholesale_price_etb);
    copy.updated_at = iso(copy.updated_at);
  }
  if (table === 'sales' && typeof copy.payment_breakdown === 'string') {
    copy.payment_breakdown = JSON.parse(copy.payment_breakdown);
  }
  return copy;
}

function hashPin(pin: string): string {
  return createHash('sha256').update(pin).digest('hex');
}

type Queryable = { query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

function repoFor(client: Queryable): Repo {
  return {
    async get<T>(table: TableName, id: string): Promise<T | null> {
      const result = await client.query(`SELECT * FROM ${SQL_TABLE[table]} WHERE id = $1`, [id]);
      return result.rows[0] ? (mapRow(table, result.rows[0]) as T) : null;
    },
    async list<T>(table: TableName): Promise<T[]> {
      const result = await client.query(`SELECT * FROM ${SQL_TABLE[table]}`);
      return result.rows.map((row) => mapRow(table, row) as T);
    },
    async upsert(table, row: object) {
      const record = row as Record<string, unknown>;
      const columns = COLUMNS[table];
      const values = columns.map((column) => {
        if (column === 'sku_barcode') return record.sku_barcode ? record.sku_barcode : null;
        if (column === 'payment_breakdown') return JSON.stringify(record.payment_breakdown ?? {});
        return record[column] ?? null;
      });
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
      const updates = columns.filter((column) => column !== 'id').map((column) => `${column} = EXCLUDED.${column}`).join(', ');
      await client.query(
        `INSERT INTO ${SQL_TABLE[table]} (${columns.join(', ')}) VALUES (${placeholders}) ON CONFLICT (id) DO UPDATE SET ${updates}`,
        values,
      );
    },
    async tryMarkEvent(id) {
      const result = await client.query('INSERT INTO processed_events (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [id]);
      return result.rows.length > 0;
    },
  };
}

export async function createPgStore(databaseUrl: string): Promise<Store> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  await pool.query(readFileSync(schemaPath(), 'utf8'));
  const existing = await pool.query('SELECT id FROM users LIMIT 1');
  if (existing.rows.length === 0) {
    const data = buildSeed({ hashPin, now: new Date() });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const repo = repoFor(client);
      for (const row of data.users) await repo.upsert('users', row);
      for (const row of data.products) await repo.upsert('products', row);
      for (const row of data.parties) await repo.upsert('parties', row);
      for (const row of data.sales) await repo.upsert('sales', row);
      for (const row of data.sale_items) await repo.upsert('sale_items', row);
      for (const row of data.ledger) await repo.upsert('ledger', row);
      for (const row of data.expenses) await repo.upsert('expenses', row);
      for (const row of data.payroll) await repo.upsert('payroll', row);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    kind: 'postgres',
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(repoFor(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async read(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const result = await fn(repoFor(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
