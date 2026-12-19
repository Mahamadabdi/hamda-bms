import type { Role, SyncOp } from './types';

export type Cap =
  | 'sell'
  | 'inventory'
  | 'ledger'
  | 'expenses'
  | 'staff'
  | 'profit'
  | 'costs'
  | 'backup'
  | 'belowCost'
  | 'shifts';

const ROLE_CAPS: Record<Role, Cap[]> = {
  OWNER: ['sell', 'inventory', 'ledger', 'expenses', 'staff', 'profit', 'costs', 'backup', 'belowCost', 'shifts'],
  MANAGER: ['sell', 'inventory', 'ledger', 'expenses', 'costs', 'belowCost', 'shifts'],
  CASHIER: ['sell', 'shifts'],
};

export function can(role: Role, cap: Cap): boolean {
  return ROLE_CAPS[role].includes(cap);
}

const OP_CAPS: Record<SyncOp, Cap | 'self-pin'> = {
  PRODUCT_UPSERT: 'inventory',
  STOCK_DELTA: 'inventory',
  SALE_CREATE: 'sell',
  PARTY_UPSERT: 'sell',
  PARTY_PAYMENT: 'sell',
  EXPENSE_CREATE: 'expenses',
  USER_UPSERT: 'staff',
  PAYROLL_CREATE: 'staff',
  SHIFT_OPEN: 'shifts',
  SHIFT_CLOSE: 'shifts',
};

export function canPush(role: Role, op: SyncOp): boolean {
  const cap = OP_CAPS[op];
  if (cap === 'self-pin') return true;
  return can(role, cap);
}
