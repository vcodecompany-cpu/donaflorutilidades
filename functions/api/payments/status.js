// GET /api/payments/status — verificação dos bindings sem expor valores.
import { json, ensureSchema, paymentsEnabled, enabledMethods } from '../../_lib/checkout.js';

export async function onRequestGet({ env }) {
  const bindings = {
    HYPERCASH_SECRET_KEY: Boolean(env.HYPERCASH_SECRET_KEY),
    HYPERCASH_PUBLIC_KEY: Boolean(env.HYPERCASH_PUBLIC_KEY),
    DB: Boolean(env.DB),
    PAYMENTS_ENABLED: String(env.PAYMENTS_ENABLED || '').toLowerCase() === 'true',
  };
  let databaseReady = false;
  if (env.DB) {
    try { await ensureSchema(env.DB); databaseReady = true; } catch { databaseReady = false; }
  }
  return json({ enabled: paymentsEnabled(env) && databaseReady, databaseReady, bindings, methods: enabledMethods(env) });
}
