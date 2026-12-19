import { AppError } from '@shared/errors';
import type { CashMovement, Expense, LedgerEntry, Party, Payroll, Product, Sale, SaleCreatePayload, SaleItem, Shift, SyncEvent, User, ZReport } from '@shared/types';
import type { Table } from 'dexie';
import { db } from './dexieDb';

interface PullBody {
  serverTime: string;
  products: Product[];
  parties: Party[];
  users: User[];
  sales: Sale[];
  sale_items: SaleItem[];
  ledger: LedgerEntry[];
  expenses: Expense[];
  payroll: Payroll[];
  shifts: Shift[];
  z_reports: ZReport[];
  movements: CashMovement[];
}

function stamp(row: object): string {
  const record = row as Record<string, string | null | undefined>;
  return record.updated_at || record.created_at || record.closed_at || record.paid_at || '';
}

function affectedIds(event: SyncEvent): string[] {
  const payload = event.payload as Record<string, unknown>;
  switch (event.op) {
    case 'PRODUCT_UPSERT':
      return [String(payload.id ?? '')];
    case 'STOCK_DELTA':
      return [String(payload.product_id ?? ''), String(payload.supplier_id ?? ''), String(payload.ledger_id ?? '')].filter(Boolean);
    case 'SALE_CREATE': {
      const body = payload as unknown as SaleCreatePayload;
      return [body.sale?.id, body.sale?.customer_id, body.credit_ledger_id, ...(body.items ?? []).map((item) => item.product_id)].filter((id): id is string => Boolean(id));
    }
    case 'PARTY_UPSERT':
      return [String(payload.id ?? '')];
    case 'PARTY_PAYMENT':
      return [String(payload.party_id ?? ''), String(payload.id ?? ''), String(payload.shift_id ?? ''), String(payload.movement_id ?? '')].filter(Boolean);
    case 'EXPENSE_CREATE': {
      const expense = payload.expense as Expense | undefined;
      return [expense?.id ?? '', String(payload.shift_id ?? ''), String(payload.movement_id ?? '')].filter(Boolean);
    }
    case 'USER_UPSERT':
      return [String(payload.id ?? '')];
    case 'PAYROLL_CREATE':
      return [String(payload.id ?? '')];
    case 'SHIFT_OPEN':
      return [String(payload.id ?? '')];
    case 'SHIFT_CLOSE':
      return [String(payload.shift_id ?? ''), String(payload.report_id ?? '')];
    default:
      return [];
  }
}

async function mergeRows<T extends { id: string }>(table: Table<T, string>, rows: T[] | undefined, blocked: Set<string>): Promise<void> {
  if (!rows?.length) return;
  for (const row of rows) {
    if (!row?.id || blocked.has(row.id)) continue;
    const local = await table.get(row.id);
    if (!local || stamp(row) >= stamp(local)) await table.put(row);
  }
}

export async function syncNow(token: string): Promise<{ pushed: number; failed: number }> {
  if (!navigator.onLine) throw new AppError('NETWORK');
  const queued = await db.sync_queue.orderBy('created_at').toArray();
  const earliestError = queued.find((event) => event.status === 'ERROR');
  const pending = queued
    .filter((event) => event.status === 'PENDING' && (!earliestError || event.created_at < earliestError.created_at))
    .slice(0, 40);

  let pushed = 0;
  let failed = 0;
  if (pending.length) {
    let response: Response;
    try {
      response = await fetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          events: pending.map((event) => ({ id: event.id, created_at: event.created_at, op: event.op, payload: event.payload })),
        }),
      });
    } catch {
      throw new AppError('NETWORK');
    }
    if (response.status === 401) throw new AppError('AUTH');
    if (!response.ok) throw new AppError('NETWORK');
    const body = (await response.json()) as { results: { id: string; ok: boolean; error?: string }[] };
    const byId = new Map(pending.map((event) => [event.id, event]));
    for (const result of body.results ?? []) {
      if (result.ok) {
        await db.sync_queue.update(result.id, { status: 'SYNCED', error: '' });
        const event = byId.get(result.id);
        if (event?.op === 'SALE_CREATE') {
          const sale = (event.payload as SaleCreatePayload).sale;
          if (sale?.id) await db.sales.update(sale.id, { sync_status: 'SYNCED' });
        }
        pushed += 1;
      } else {
        await db.sync_queue.update(result.id, { status: 'ERROR', error: result.error || 'SERVER' });
        failed += 1;
      }
    }
  }

  const since = (await db.settings.get('sync_cursor'))?.value ?? '1970-01-01T00:00:00.000Z';
  let pullResponse: Response;
  try {
    pullResponse = await fetch(`/api/sync/pull?since=${encodeURIComponent(since)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new AppError('NETWORK');
  }
  if (pullResponse.status === 401) throw new AppError('AUTH');
  if (!pullResponse.ok) throw new AppError('NETWORK');
  const remote = (await pullResponse.json()) as PullBody;
  const stillPending = await db.sync_queue.filter((event) => event.status !== 'SYNCED').toArray();
  const blocked = new Set<string>();
  for (const event of stillPending) for (const id of affectedIds(event)) blocked.add(id);

  await mergeRows(db.products, remote.products, blocked);
  await mergeRows(db.parties, remote.parties, blocked);
  await mergeRows(db.users, remote.users, blocked);
  await mergeRows(db.sales, remote.sales, blocked);
  await mergeRows(db.ledger, remote.ledger, blocked);
  await mergeRows(db.expenses, remote.expenses, blocked);
  await mergeRows(db.payroll, remote.payroll, blocked);
  await mergeRows(db.shifts, remote.shifts, blocked);
  await mergeRows(db.z_reports, remote.z_reports, blocked);
  await mergeRows(db.movements, remote.movements, blocked);
  for (const item of remote.sale_items ?? []) {
    if (blocked.has(item.id) || blocked.has(item.sale_id)) continue;
    await db.sale_items.put(item);
  }
  if (remote.serverTime) await db.settings.put({ key: 'sync_cursor', value: remote.serverTime });
  return { pushed, failed };
}
