import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import cors from 'cors';
import express from 'express';
import { AppError } from '../shared/errors';
import type { CashMovement, Expense, LedgerEntry, Party, Payroll, Product, Role, Sale, SaleItem, Shift, User, ZReport } from '../shared/types';
import { applyEvent, type IncomingEvent } from './applyEvent';
import { createFileStore } from './fileStore';
import { dataFilePath, projectRoot, webDistDir } from './paths';
import { createPgStore } from './pgStore';
import type { Store } from './repo';

function loadEnv(): void {
  const file = join(projectRoot(), '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (!match) continue;
    const key = match[1].trim();
    if (!process.env[key]) process.env[key] = match[2].trim().replace(/^["']|["']$/g, '');
  }
}

function hashPin(pin: string): string {
  return createHash('sha256').update(pin).digest('hex');
}

function publicUser(user: User) {
  return { id: user.id, username: user.username, full_name: user.full_name, role: user.role as Role };
}

async function main() {
  loadEnv();
  let store: Store;
  const dataPath = dataFilePath();
  if (process.env.DATABASE_URL) {
    try {
      store = await createPgStore(process.env.DATABASE_URL);
      console.log('PostgreSQL connected');
    } catch (error) {
      console.error('PostgreSQL unavailable, using the file database.', error);
      store = await createFileStore(dataPath);
    }
  } else {
    store = await createFileStore(dataPath);
    console.log(`File database ready at ${dataPath}. Set DATABASE_URL to use PostgreSQL.`);
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, store: store.kind, currency: 'ETB', time: new Date().toISOString() });
  });

  app.post('/api/auth/login', async (req, res) => {
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const pin = String(req.body?.pin ?? '');
    const session = await store.transaction(async (repo) => {
      const users = await repo.list<User>('users');
      const user = users.find((row) => row.username === username && row.active && row.pin_hash === hashPin(pin));
      if (!user) return null;
      const token = randomBytes(32).toString('hex');
      await repo.upsert('sessions', { id: token, user_id: user.id, created_at: new Date().toISOString() });
      return { token, user: publicUser(user) };
    });
    if (!session) {
      res.status(401).json({ error: 'PIN' });
      return;
    }
    res.json(session);
  });

  async function actorFrom(header: string | undefined) {
    const token = (header || '').replace(/^Bearer\s+/i, '');
    if (!token) return null;
    return store.read(async (repo) => {
      const session = await repo.get<{ user_id: string }>('sessions', token);
      if (!session) return null;
      const user = await repo.get<User>('users', session.user_id);
      if (!user || !user.active) return null;
      return user;
    });
  }

  app.post('/api/sync/push', async (req, res) => {
    const user = await actorFrom(req.header('authorization'));
    if (!user) {
      res.status(401).json({ error: 'AUTH' });
      return;
    }
    const events = (Array.isArray(req.body?.events) ? req.body.events : []) as IncomingEvent[];
    const results: { id: string; ok: boolean; error?: string }[] = [];
    for (const event of events.slice(0, 40)) {
      try {
        await store.transaction((repo) => applyEvent(repo, event, { id: user.id, role: user.role }));
        results.push({ id: event.id, ok: true });
      } catch (error) {
        results.push({ id: event.id, ok: false, error: error instanceof AppError ? error.code : 'SERVER' });
        break;
      }
    }
    res.json({ results });
  });

  app.get('/api/sync/pull', async (req, res) => {
    const user = await actorFrom(req.header('authorization'));
    if (!user) {
      res.status(401).json({ error: 'AUTH' });
      return;
    }
    const since = String(req.query.since ?? '');
    const after = <T extends object>(rows: T[], field: string) => rows.filter((row) => String((row as Record<string, unknown>)[field] ?? '') > since);
    const body = await store.read(async (repo) => {
      const sales = after(await repo.list<Sale>('sales'), 'created_at');
      const saleIds = new Set(sales.map((sale) => sale.id));
      const items = (await repo.list<SaleItem>('sale_items')).filter((item) => saleIds.has(item.sale_id));
      return {
        serverTime: new Date().toISOString(),
        products: after(await repo.list<Product>('products'), 'updated_at'),
        parties: after(await repo.list<Party>('parties'), 'updated_at'),
        users: after(await repo.list<User>('users'), 'updated_at'),
        sales,
        sale_items: items,
        ledger: after(await repo.list<LedgerEntry>('ledger'), 'created_at'),
        expenses: after(await repo.list<Expense>('expenses'), 'created_at'),
        payroll: after(await repo.list<Payroll>('payroll'), 'paid_at'),
        shifts: after(await repo.list<Shift>('shifts'), 'updated_at'),
        z_reports: after(await repo.list<ZReport>('z_reports'), 'closed_at'),
        movements: after(await repo.list<CashMovement>('movements'), 'created_at'),
      };
    });
    res.json(body);
  });

  app.get('/api/backup', async (req, res) => {
    const user = await actorFrom(req.header('authorization'));
    if (!user) {
      res.status(401).json({ error: 'AUTH' });
      return;
    }
    if (user.role !== 'OWNER') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    const dump = await store.read(async (repo) => ({
      exported_at: new Date().toISOString(),
      currency: 'ETB',
      store: store.kind,
      products: await repo.list('products'),
      parties: await repo.list('parties'),
      sales: await repo.list('sales'),
      sale_items: await repo.list('sale_items'),
      ledger: await repo.list('ledger'),
      shifts: await repo.list('shifts'),
      z_reports: await repo.list('z_reports'),
      movements: await repo.list('movements'),
      expenses: await repo.list('expenses'),
      payroll: await repo.list('payroll'),
      users: (await repo.list<User>('users')).map(publicUser),
    }));
    res.setHeader('Content-Disposition', 'attachment; filename="hamda-bms-cloud.json"');
    res.json(dump);
  });

  const dist = webDistDir();
  if (existsSync(dist)) {
    app.use(express.static(dist, { maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0, index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(join(dist, 'index.html'));
    });
  } else if (process.env.NODE_ENV === 'production') {
    console.warn(`Web build not found at ${dist}. Run npm run build before npm start.`);
  }

  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '0.0.0.0';
  app.listen(port, host, () => {
    const shown = host === '0.0.0.0' ? 'localhost' : host;
    console.log(`Hamda BMS ready on http://${shown}:${port}`);
    console.log(`Health: http://${shown}:${port}/api/health`);
  });
}

void main();
