-- Envio de vendas pagas para a UTMify
ALTER TABLE checkout_orders ADD COLUMN client_ip TEXT;
ALTER TABLE checkout_orders ADD COLUMN tracking_json TEXT;
ALTER TABLE checkout_orders ADD COLUMN utmify_state TEXT;
ALTER TABLE checkout_orders ADD COLUMN utmify_attempt_at TEXT;
ALTER TABLE checkout_orders ADD COLUMN utmify_error TEXT;
ALTER TABLE checkout_orders ADD COLUMN utmify_pending TEXT;
