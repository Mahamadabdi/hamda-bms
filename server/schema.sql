CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  username VARCHAR(40) UNIQUE NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  role VARCHAR(20) NOT NULL,
  pin_hash VARCHAR(128) NOT NULL,
  phone VARCHAR(30) NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY,
  sku_barcode VARCHAR(64),
  name VARCHAR(150) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'General',
  buying_price_etb NUMERIC(12,2) NOT NULL DEFAULT 0,
  retail_price_etb NUMERIC(12,2) NOT NULL DEFAULT 0,
  wholesale_price_etb NUMERIC(12,2),
  wholesale_min_qty INT NOT NULL DEFAULT 10,
  stock_qty INT NOT NULL DEFAULT 0,
  low_stock_threshold INT NOT NULL DEFAULT 5,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS products_sku_unique ON products (sku_barcode) WHERE sku_barcode IS NOT NULL AND sku_barcode <> '';

CREATE TABLE IF NOT EXISTS parties (
  id UUID PRIMARY KEY,
  party_type VARCHAR(20) NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  phone_whatsapp VARCHAR(30) NOT NULL DEFAULT '',
  balance_etb NUMERIC(12,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shifts (
  id UUID PRIMARY KEY,
  cashier_id UUID NOT NULL,
  opening_float_etb NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY,
  receipt_number VARCHAR(32) UNIQUE NOT NULL,
  customer_id UUID,
  cashier_id UUID NOT NULL,
  shift_id UUID,
  subtotal_etb NUMERIC(12,2) NOT NULL,
  discount_etb NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_etb NUMERIC(12,2) NOT NULL,
  total_cost_etb NUMERIC(12,2) NOT NULL,
  net_profit_etb NUMERIC(12,2) NOT NULL,
  payment_method VARCHAR(30) NOT NULL,
  payment_breakdown JSONB NOT NULL,
  sync_status VARCHAR(20) NOT NULL DEFAULT 'SYNCED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sale_items (
  id UUID PRIMARY KEY,
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id UUID,
  product_name VARCHAR(150) NOT NULL,
  qty INT NOT NULL,
  unit_price_sold_etb NUMERIC(12,2) NOT NULL,
  unit_cost_at_sale_etb NUMERIC(12,2) NOT NULL,
  line_total_etb NUMERIC(12,2) NOT NULL,
  line_profit_etb NUMERIC(12,2) NOT NULL,
  price_tier VARCHAR(20) NOT NULL
);

CREATE TABLE IF NOT EXISTS ledger (
  id UUID PRIMARY KEY,
  party_id UUID NOT NULL,
  kind VARCHAR(30) NOT NULL,
  amount_etb NUMERIC(12,2) NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  sale_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cash_movements (
  id UUID PRIMARY KEY,
  shift_id UUID,
  direction VARCHAR(8) NOT NULL,
  channel VARCHAR(12) NOT NULL,
  amount_etb NUMERIC(12,2) NOT NULL,
  reason VARCHAR(160) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shift_z_reports (
  id UUID PRIMARY KEY,
  shift_id UUID NOT NULL,
  cashier_id UUID NOT NULL,
  expected_cash_etb NUMERIC(12,2) NOT NULL,
  counted_cash_etb NUMERIC(12,2) NOT NULL,
  expected_mobile_money_etb NUMERIC(12,2) NOT NULL,
  counted_mobile_money_etb NUMERIC(12,2) NOT NULL,
  variance_etb NUMERIC(12,2) NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY,
  category VARCHAR(80) NOT NULL,
  amount_etb NUMERIC(12,2) NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payroll (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  period VARCHAR(20) NOT NULL,
  amount_etb NUMERIC(12,2) NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS processed_events (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
