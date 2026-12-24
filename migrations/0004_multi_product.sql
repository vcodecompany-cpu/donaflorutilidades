-- Vários produtos: o preço deixa de ser travado no banco (vem do catálogo no servidor)
-- e o pedido passa a registrar produto, quantidade e valor unitário. Pedidos antigos viram Mini Mop.
-- Reconstrói checkout_orders e checkout_payments preservando tudo. A ordem evita qualquer
-- momento em que um pagamento aponte para um pedido inexistente:
-- novas tabelas -> cópia -> remove as antigas (filha primeiro) -> renomeia.
PRAGMA defer_foreign_keys = true;

CREATE TABLE checkout_orders_new (
  id TEXT PRIMARY KEY,
  idempotency_hash TEXT NOT NULL UNIQUE,
  access_hash TEXT NOT NULL,
  product_id TEXT NOT NULL DEFAULT 'mini-mop',
  product_name TEXT,
  kit INTEGER NOT NULL CHECK (kit IN (1,2,3)),
  quantity INTEGER,
  unit_price INTEGER,
  amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('PIX','CREDIT_CARD','BOLETO')),
  installments INTEGER NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 3),
  status TEXT NOT NULL DEFAULT 'PENDING',
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_cpf TEXT NOT NULL,
  shipping_json TEXT NOT NULL,
  ip_hash TEXT,
  client_ip TEXT,
  tracking_json TEXT,
  utmify_state TEXT,
  utmify_pending TEXT,
  utmify_attempt_at TEXT,
  utmify_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO checkout_orders_new (id, idempotency_hash, access_hash, product_id, product_name, kit, quantity, unit_price, amount, method, installments, status,
  customer_name, customer_email, customer_phone, customer_cpf, shipping_json, ip_hash, client_ip, tracking_json, utmify_state, utmify_pending, utmify_attempt_at, utmify_error, created_at, updated_at)
SELECT id, idempotency_hash, access_hash, 'mini-mop', 'Mini Mop Dobrável', kit, kit, CAST(ROUND(amount * 1.0 / kit) AS INTEGER), amount, method, installments, status,
  customer_name, customer_email, customer_phone, customer_cpf, shipping_json, ip_hash, client_ip, tracking_json, utmify_state, utmify_pending, utmify_attempt_at, utmify_error, created_at, updated_at
FROM checkout_orders;

CREATE TABLE checkout_payments_new (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES checkout_orders_new(id),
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
INSERT INTO checkout_payments_new SELECT id, order_id, method, amount, status, provider_id, pix_qrcode, pix_expires_at, boleto_url, boleto_digitable_line,
  boleto_barcode, boleto_expires_at, card_brand, card_last_digits, refused_reason, paid_at, last_checked_at, created_at, updated_at FROM checkout_payments;

DROP TABLE checkout_payments;
DROP TABLE checkout_orders;
-- Renomear a tabela de pedidos atualiza sozinho a referência de checkout_payments_new.
ALTER TABLE checkout_orders_new RENAME TO checkout_orders;
ALTER TABLE checkout_payments_new RENAME TO checkout_payments;

CREATE INDEX IF NOT EXISTS checkout_orders_ip_idx ON checkout_orders(ip_hash, created_at);
CREATE INDEX IF NOT EXISTS checkout_orders_cpf_idx ON checkout_orders(customer_cpf, created_at);
CREATE INDEX IF NOT EXISTS checkout_orders_product_idx ON checkout_orders(product_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS checkout_payments_one_active
  ON checkout_payments(order_id) WHERE status IN ('CREATING','UNKNOWN','PROCESSING','WAITING_PAYMENT','IN_ANALYSIS','AUTHORIZED','PAID');
