-- Esquema do checkout próprio. As mesmas instruções rodam automaticamente
-- no backend (ensureSchema em functions/_lib/checkout.js); este arquivo serve
-- para aplicar manualmente com: wrangler d1 execute donaflora-db --file migrations/0002_checkout.sql
CREATE TABLE IF NOT EXISTS checkout_orders (
  id TEXT PRIMARY KEY,
  idempotency_hash TEXT NOT NULL UNIQUE,
  access_hash TEXT NOT NULL,
  kit INTEGER NOT NULL CHECK (kit IN (1,2,3)),
  amount INTEGER NOT NULL CHECK ((kit=1 AND amount=2990) OR (kit=2 AND amount=4700) OR (kit=3 AND amount=5990)),
  method TEXT NOT NULL CHECK (method IN ('PIX','CREDIT_CARD','BOLETO')),
  installments INTEGER NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 3),
  status TEXT NOT NULL DEFAULT 'PENDING',
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_cpf TEXT NOT NULL,
  shipping_json TEXT NOT NULL,
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

CREATE TABLE IF NOT EXISTS checkout_payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES checkout_orders(id),
  method TEXT NOT NULL CHECK (method IN ('PIX','CREDIT_CARD','BOLETO')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'CREATING',
  provider_id TEXT UNIQUE,
  pix_qrcode TEXT,
  pix_expires_at TEXT,
  boleto_url TEXT,
  boleto_digitable_line TEXT,
  boleto_barcode TEXT,
  boleto_expires_at TEXT,
  card_brand TEXT,
  card_last_digits TEXT,
  refused_reason TEXT,
  paid_at TEXT,
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

CREATE UNIQUE INDEX IF NOT EXISTS checkout_payments_one_active
  ON checkout_payments(order_id) WHERE status IN ('CREATING','UNKNOWN','PROCESSING','WAITING_PAYMENT','IN_ANALYSIS','AUTHORIZED','PAID');

CREATE INDEX IF NOT EXISTS checkout_orders_ip_idx ON checkout_orders(ip_hash, created_at);

CREATE INDEX IF NOT EXISTS checkout_orders_cpf_idx ON checkout_orders(customer_cpf, created_at);

CREATE TABLE IF NOT EXISTS checkout_webhook_events (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  reported_status TEXT,
  result TEXT,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
