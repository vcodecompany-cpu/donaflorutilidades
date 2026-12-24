// GET /api/payments/config?product=<id> — dados públicos para o navegador (a chave pública é feita para ficar no navegador).
import { json, paymentsEnabled, enabledMethods, MAX_INSTALLMENTS } from '../../_lib/checkout.js';
import { getProduct } from '../../_lib/products.js';

export function onRequestGet({ env, request }) {
  const enabled = paymentsEnabled(env);
  const asked = request ? new URL(request.url).searchParams.get('product') : null;
  const product = getProduct(asked) || getProduct();
  return json({
    enabled,
    publicKey: enabled ? env.HYPERCASH_PUBLIC_KEY : null,
    methods: enabled ? enabledMethods(env) : [],
    product: product.id,
    kits: Object.fromEntries(Object.entries(product.offers).map(([k, v]) => [k, { amount: v.amount, maxInstallments: MAX_INSTALLMENTS[k] }])),
  });
}
