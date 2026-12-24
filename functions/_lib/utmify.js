// Envio de vendas para a UTMify (docs: https://docs.utmify.com.br/envio-de-vendas).
// - Pix/boleto gerado: envia uma vez como "waiting_payment".
// - Pago: envia uma vez como "paid" (mesmo orderId e createdAt, como a documentação pede).
// Cada envio tem trava no banco; se a UTMify falhar, a próxima consulta de status ou o próximo webhook tenta de novo.
// Compra no Pixel da Meta: só a venda paga deve virar "Purchase" (configuração do Pixel dentro da UTMify).
import { getProduct, getOffer } from './products.js';

const ENDPOINT = 'https://api.utmify.com.br/api-credentials/orders';
const TRACKING_KEYS = ['src', 'sck', 'utm_source', 'utm_campaign', 'utm_medium', 'utm_content', 'utm_term'];
// Guardados no pedido para conferência; a API da UTMify só recebe os sete acima.
const EXTRA_KEYS = ['fbclid', 'utm_id'];
const METHOD = { PIX: 'pix', CREDIT_CARD: 'credit_card', BOLETO: 'boleto' };
const RETRY_AFTER_MS = 2 * 60 * 1000;

// Parâmetros de rastreamento vindos do navegador: só as chaves conhecidas, como texto curto.
export function cleanTracking(input, withExtras = false) {
  const out = {};
  for (const k of withExtras ? TRACKING_KEYS.concat(EXTRA_KEYS) : TRACKING_KEYS) {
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

function productLine(order, payment) {
  const product = getProduct(order.product_id) || getProduct();
  const offer = getOffer(product, order.kit);
  return { id: offer ? offer.externalRef : product.id, name: offer ? offer.title : product.shortName, planId: null, planName: null, quantity: 1, priceInCents: payment.amount };
}

export function buildUtmifyOrder(order, payment, paid = true) {
  const tracking = (() => { try { return cleanTracking(JSON.parse(order.tracking_json || '{}')); } catch { return cleanTracking({}); } })();
  const customer = { name: order.customer_name, email: order.customer_email, phone: order.customer_phone || null, document: order.customer_cpf || null, country: 'BR' };
  if (order.client_ip) customer.ip = order.client_ip;
  return {
    orderId: order.id,
    platform: 'DonaFloraUtilidades',
    paymentMethod: METHOD[payment.method],
    status: paid ? 'paid' : 'waiting_payment',
    createdAt: utcStamp(order.created_at),
    approvedDate: paid ? (utcStamp(payment.paid_at) || utcStamp(Date.now())) : null,
    refundedAt: null,
    customer,
    products: [productLine(order, payment)],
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
    const { ok, detail } = await send(env, buildUtmifyOrder(order, payment, true));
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

async function send(env, payload) {
  const doFetch = env.__fetch || fetch;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    const res = await doFetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-token': env.UTMIFY_API_TOKEN }, body: JSON.stringify(payload), signal: ctrl.signal });
    clearTimeout(t);
    if (res.ok) return { ok: true, detail: '' };
    return { ok: false, detail: ('HTTP ' + res.status + ' ' + (await res.text().catch(() => ''))).slice(0, 300) };
  } catch (err) { return { ok: false, detail: String(err && err.message || err).slice(0, 300) }; }
}

// Pix ou boleto gerado e ainda não pago: envia uma vez como pendente. Nunca lança erro.
export async function reportPendingOrder(env, orderId) {
  try {
    const db = env.DB;
    if (!db || !env.UTMIFY_API_TOKEN || !orderId) return 'skipped';
    const staleBefore = new Date(Date.now() - RETRY_AFTER_MS).toISOString();
    // Só se o pedido ainda estiver pendente e a venda paga ainda não tiver sido enviada.
    const claim = await db.prepare(`UPDATE checkout_orders SET utmify_pending = 'SENDING', utmify_attempt_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ? AND status = 'PENDING' AND method IN ('PIX','BOLETO') AND utmify_state IS NULL
        AND (utmify_pending IS NULL OR utmify_pending = 'FAILED' OR (utmify_pending = 'SENDING' AND utmify_attempt_at < ?))`)
      .bind(orderId, staleBefore).run();
    if (!claim.meta || !claim.meta.changes) return 'not-claimed';
    const order = await db.prepare('SELECT * FROM checkout_orders WHERE id = ?').bind(orderId).first();
    const payment = await db.prepare("SELECT * FROM checkout_payments WHERE order_id = ? AND status = 'WAITING_PAYMENT' ORDER BY created_at DESC LIMIT 1").bind(orderId).first();
    if (!order || !payment) {
      await db.prepare("UPDATE checkout_orders SET utmify_pending = NULL WHERE id = ?").bind(orderId).run();
      return 'no-pending-payment';
    }
    const { ok, detail } = await send(env, buildUtmifyOrder(order, payment, false));
    await db.prepare("UPDATE checkout_orders SET utmify_pending = ?, utmify_error = ? WHERE id = ?").bind(ok ? 'SENT' : 'FAILED', ok ? null : detail, orderId).run();
    if (!ok) console.error('utmify_pending_failed', orderId, detail);
    return ok ? 'sent' : 'failed';
  } catch (err) {
    console.error('utmify_pending_error', err && err.message);
    return 'error';
  }
}
