export type TableName =
  | 'users'
  | 'products'
  | 'parties'
  | 'sales'
  | 'sale_items'
  | 'ledger'
  | 'shifts'
  | 'z_reports'
  | 'movements'
  | 'expenses'
  | 'payroll'
  | 'sessions';

export interface Repo {
  get<T>(table: TableName, id: string): Promise<T | null>;
  list<T>(table: TableName): Promise<T[]>;
  upsert(table: TableName, row: object): Promise<void>;
  tryMarkEvent(id: string): Promise<boolean>;
}

export interface Store {
  kind: 'file' | 'postgres';
  transaction<T>(fn: (repo: Repo) => Promise<T>): Promise<T>;
  read<T>(fn: (repo: Repo) => Promise<T>): Promise<T>;
}
