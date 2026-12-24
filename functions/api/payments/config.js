// GET /api/payments/config — dados públicos para o navegador (a chave pública é feita para ficar no navegador).
import { json, paymentsEnabled, enabledMethods, KITS, MAX_INSTALLMENTS } from '../../_lib/checkout.js';

export function onRequestGet({ env }) {
  const enabled = paymentsEnabled(env);
  return json({
    enabled,
    publicKey: enabled ? env.HYPERCASH_PUBLIC_KEY : null,
    methods: enabled ? enabledMethods(env) : [],
    kits: Object.fromEntries(Object.entries(KITS).map(([k, v]) => [k, { amount: v.amount, maxInstallments: MAX_INSTALLMENTS[k] }])),
  });
}
