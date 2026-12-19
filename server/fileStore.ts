import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { buildSeed } from '../shared/seed';
import type { TableName, Repo, Store } from './repo';

interface FileDB {
  events: string[];
  users: { id: string }[];
  products: { id: string }[];
  parties: { id: string }[];
  sales: { id: string }[];
  sale_items: { id: string }[];
  ledger: { id: string }[];
  shifts: { id: string }[];
  z_reports: { id: string }[];
  movements: { id: string }[];
  expenses: { id: string }[];
  payroll: { id: string }[];
  sessions: { id: string }[];
}

function empty(): FileDB {
  return {
    events: [],
    users: [],
    products: [],
    parties: [],
    sales: [],
    sale_items: [],
    ledger: [],
    shifts: [],
    z_reports: [],
    movements: [],
    expenses: [],
    payroll: [],
    sessions: [],
  };
}

export function hashPin(pin: string): string {
  return createHash('sha256').update(pin).digest('hex');
}

export async function createFileStore(filePath: string): Promise<Store> {
  mkdirSync(dirname(filePath), { recursive: true });
  let state: FileDB = existsSync(filePath) ? { ...empty(), ...JSON.parse(readFileSync(filePath, 'utf8')) } : empty();
  if (!state.users?.length) {
    const data = buildSeed({ hashPin, now: new Date() });
    state = {
      ...empty(),
      users: data.users,
      products: data.products,
      parties: data.parties,
      sales: data.sales,
      sale_items: data.sale_items,
      ledger: data.ledger,
      expenses: data.expenses,
      payroll: data.payroll,
    };
    writeFileSync(filePath, JSON.stringify(state, null, 2));
  }

  let tail: Promise<unknown> = Promise.resolve();
  const lock = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const repoFor = (): Repo => ({
    async get<T>(table: TableName, id: string) {
      const row = (state[table] as { id: string }[]).find((item) => item.id === id);
      return row ? (structuredClone(row) as T) : null;
    },
    async list<T>(table: TableName) {
      return structuredClone(state[table]) as T[];
    },
    async upsert(table: TableName, row: object) {
      const record = row as { id?: string };
      const id = String(record.id ?? '');
      const bucket = state[table] as { id: string }[];
      const index = bucket.findIndex((item) => item.id === id);
      const copy = structuredClone(record) as { id: string };
      if (index >= 0) bucket[index] = copy;
      else bucket.push(copy);
    },
    async tryMarkEvent(id: string) {
      if (state.events.includes(id)) return false;
      state.events.push(id);
      return true;
    },
  });

  const persist = () => writeFileSync(filePath, JSON.stringify(state));

  return {
    kind: 'file',
    transaction(fn) {
      return lock(async () => {
        const snapshot = structuredClone(state);
        try {
          const result = await fn(repoFor());
          persist();
          return result;
        } catch (error) {
          state = snapshot;
          throw error;
        }
      });
    },
    read(fn) {
      return lock(() => fn(repoFor()));
    },
  };
}
