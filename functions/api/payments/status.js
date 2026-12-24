const schema = [
  "CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 3), amount INTEGER NOT NULL CHECK(amount > 0), currency TEXT NOT NULL DEFAULT 'BRL', customer_json TEXT NOT NULL, shipping_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), provider_id TEXT UNIQUE, method TEXT NOT NULL CHECK(method IN ('PIX','CREDIT_CARD')), amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS webhook_events (id TEXT PRIMARY KEY, provider_id TEXT, event_type TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, processed_at TEXT)",
  "CREATE TABLE IF NOT EXISTS tracking_events (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), destination TEXT NOT NULL, event_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(order_id,destination,event_type))",
  "CREATE INDEX IF NOT EXISTS payments_order_idx ON payments(order_id)"
];
export async function onRequestGet({env}) {
  const headers = {'Cache-Control':'no-store'};
  if (!env.DB) return Response.json({enabled:false,databaseReady:false},{status:503,headers});
  try {
    const tables = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('orders','payments','webhook_events','tracking_events')").all();
    if (tables.results.length !== 4) await env.DB.batch(schema.map(sql=>env.DB.prepare(sql)));
    return Response.json({enabled:false,databaseReady:true},{headers});
  } catch {
    return Response.json({enabled:false,databaseReady:false},{status:503,headers});
  }
}
