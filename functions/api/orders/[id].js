// GET /api/orders/:id  (header Authorization: Bearer <accessToken>)
// Consulta o status do pagamento. Quando ainda está em aberto, confirma direto na API da HyperCash.
import { HttpError, json, ensureSchema, sha256, timingSafeEqual, isOpen, hypercash, unwrapTransaction, applyTransaction, publicPayment, paymentsEnabled } from '../../_lib/checkout.js';
import { reportPaidOrder, reportPendingOrder } from '../../_lib/utmify.js';

const RECHECK_MS = 4000;

export async function onRequestGet({ request, env, params, waitUntil }) {
  try {
    if (!env.DB) throw new HttpError(503, 'Indisponível.');
    const id = String(params.id || '');
    if (!/^DF[A-Z0-9x]{6,30}$/i.test(id)) throw new HttpError(404, 'Pedido não encontrado.');
    const auth = request.headers.get('Authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) throw new HttpError(401, 'Acesso negado.');
    await ensureSchema(env.DB);
    const order = await env.DB.prepare('SELECT id, access_hash, status FROM checkout_orders WHERE id = ?').bind(id).first();
    if (!order || !timingSafeEqual(order.access_hash, await sha256('acc:' + token))) throw new HttpError(404, 'Pedido não encontrado.');

    let payment = await env.DB.prepare('SELECT * FROM checkout_payments WHERE order_id = ? ORDER BY created_at DESC LIMIT 1').bind(id).first();
    if (!payment) throw new HttpError(404, 'Pedido não encontrado.');

    const last = payment.last_checked_at ? Date.parse(payment.last_checked_at) : 0;
    if (isOpen(payment.status) && payment.provider_id && paymentsEnabled(env) && Date.now() - last > RECHECK_MS) {
      try {
        const tx = unwrapTransaction(await hypercash(env, '/api/user/transactions/' + encodeURIComponent(payment.provider_id), { timeoutMs: 10000 }));
        if (tx) await applyTransaction(env.DB, payment, tx);
        else await env.DB.prepare("UPDATE checkout_payments SET last_checked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(payment.id).run();
      } catch (err) {
        console.error('order_status_check_failed', err && err.message);
      }
      payment = await env.DB.prepare('SELECT * FROM checkout_payments WHERE id = ?').bind(payment.id).first();
    }
    // Pago: garante o envio da venda para a UTMify (só envia uma vez; reenvia se a anterior falhou).
    const job = payment.status === 'PAID' ? reportPaidOrder(env, id) : payment.status === 'WAITING_PAYMENT' ? reportPendingOrder(env, id) : null;
    if (job) { if (waitUntil) waitUntil(job); else await job; }
    return json({ orderId: id, payment: publicPayment(payment) });
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error('order_status_error', err && err.message);
    return json({ error: 'Não foi possível consultar agora.' }, 500);
  }
}
