// Envio de vendas PAGAS para a UTMify (docs: https://docs.utmify.com.br/envio-de-vendas).
// Só envia pedidos com status PAID. Cada pedido é enviado uma única vez (trava no banco);
// se a UTMify falhar, a próxima consulta de status ou o próximo webhook tenta de novo.
// A UTMify repassa a compra para o Pixel da Meta configurado na conta dela.
import { KITS } from './checkout.js';

const ENDPOINT = 'https://api.utmify.com.br/api-credentials/orders';
const TRACKING_KEYS = ['src', 'sck', 'utm_source', 'utm_campaign', 'utm_medium', 'utm_content', 'utm_term'];
const METHOD = { PIX: 'pix', CREDIT_CARD: 'credit_card', BOLETO: 'boleto' };
const RETRY_AFTER_MS = 2 * 60 * 1000;

// Parâmetros de rastreamento vindos do navegador: só as chaves conhecidas, como texto curto.
export function cleanTracking(input) {
  const out = {};
  for (const k of TRACKING_KEYS) {
    const v = input && typeof input === 'object' ? input[k] : null;
    out[k] = typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null;
  }
  return out;
}

// "YYYY-MM-DD HH:MM:SS" em UTC, como a UTMify pede.
export function utcStamp(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function buildUtmifyOrder(order, payment) {
  const tracking = (() => { try { return cleanTracking(JSON.parse(order.tracking_json || '{}')); } catch { return cleanTracking({}); } })();
  const customer = { name: order.customer_name, email: order.customer_email, phone: order.customer_phone || null, document: order.customer_cpf || null, country: 'BR' };
  if (order.client_ip) customer.ip = order.client_ip;
  return {
    orderId: order.id,
    platform: 'DonaFloraUtilidades',
    paymentMethod: METHOD[payment.method],
    status: 'paid',
    createdAt: utcStamp(order.created_at),
    approvedDate: utcStamp(payment.paid_at) || utcStamp(Date.now()),
    refundedAt: null,
    customer,
    products: [{ id: 'mini-mop-kit-' + order.kit, name: KITS[order.kit].title, planId: null, planName: null, quantity: 1, priceInCents: payment.amount }],
    trackingParameters: tracking,
    // A taxa do gateway não é informada pela API; a documentação permite comissão = valor total nesse caso.
    commission: { totalPriceInCents: payment.amount, gatewayFeeInCents: 0, userCommissionInCents: payment.amount },
  };
}

// Envia o pedido pago, se ainda não foi enviado. Nunca lança erro (não pode atrapalhar o pagamento).
export async function reportPaidOrder(env, orderId) {
  try {
    const db = env.DB;
    if (!db || !env.UTMIFY_API_TOKEN || !orderId) return 'skipped';
    const staleBefore = new Date(Date.now() - RETRY_AFTER_MS).toISOString();
    // Trava: só um envio por pedido, e só se estiver PAGO.
    const claim = await db.prepare(`UPDATE checkout_orders SET utmify_state = 'SENDING', utmify_attempt_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ? AND status = 'PAID' AND (utmify_state IS NULL OR utmify_state = 'FAILED' OR (utmify_state = 'SENDING' AND utmify_attempt_at < ?))`)
      .bind(orderId, staleBefore).run();
    if (!claim.meta || !claim.meta.changes) return 'not-claimed';
    const order = await db.prepare('SELECT * FROM checkout_orders WHERE id = ?').bind(orderId).first();
    const payment = await db.prepare("SELECT * FROM checkout_payments WHERE order_id = ? AND status = 'PAID' ORDER BY created_at DESC LIMIT 1").bind(orderId).first();
    if (!order || !payment) {
      await db.prepare("UPDATE checkout_orders SET utmify_state = NULL WHERE id = ?").bind(orderId).run();
      return 'no-paid-payment';
    }
    const doFetch = env.__fetch || fetch;
    let ok = false, detail = '';
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 10000);
      const res = await doFetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-token': env.UTMIFY_API_TOKEN }, body: JSON.stringify(buildUtmifyOrder(order, payment)), signal: ctrl.signal });
      clearTimeout(t);
      ok = res.ok;
      if (!ok) detail = ('HTTP ' + res.status + ' ' + (await res.text().catch(() => ''))).slice(0, 300);
    } catch (err) { detail = String(err && err.message || err).slice(0, 300); }
    if (ok) {
      // Depois de enviado, o IP não é mais necessário: apaga.
      await db.prepare("UPDATE checkout_orders SET utmify_state = 'SENT', utmify_error = NULL, client_ip = NULL WHERE id = ?").bind(orderId).run();
      return 'sent';
    }
    await db.prepare("UPDATE checkout_orders SET utmify_state = 'FAILED', utmify_error = ? WHERE id = ?").bind(detail, orderId).run();
    console.error('utmify_failed', orderId, detail);
    return 'failed';
  } catch (err) {
    console.error('utmify_error', err && err.message);
    return 'error';
  }
}
