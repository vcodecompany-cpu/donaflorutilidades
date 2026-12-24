// POST /api/webhooks/hypercash?p=<paymentId>&s=<assinatura>
// A documentação da HyperCash não publica assinatura de webhook. Por isso:
//  1) a URL de cada cobrança leva uma assinatura HMAC (derivada da chave secreta) do id do pagamento;
//  2) o conteúdo do webhook nunca é usado como verdade: a transação é consultada direto na API;
//  3) valor, id da transação e id do pedido são conferidos antes de atualizar o banco;
//  4) eventos repetidos são ignorados (idempotência).
import { json, ensureSchema, webhookSignature, timingSafeEqual, hypercash, unwrapTransaction, applyTransaction, normalizeStatus, sha256 } from '../../_lib/checkout.js';
import { reportPaidOrder } from '../../_lib/utmify.js';

export async function onRequestPost({ request, env, waitUntil }) {
  const ok = () => json({ received: true });
  try {
    if (!env.DB || !env.HYPERCASH_SECRET_KEY) return json({ error: 'unavailable' }, 503);
    const url = new URL(request.url);
    const paymentId = url.searchParams.get('p') || '';
    const sig = url.searchParams.get('s') || '';
    if (!/^pay_[A-Za-z0-9_-]{10,40}$/.test(paymentId) || !timingSafeEqual(sig, await webhookSignature(env.HYPERCASH_SECRET_KEY, paymentId))) {
      return json({ error: 'forbidden' }, 403);
    }
    const raw = await request.text();
    if (raw.length > 64 * 1024) return json({ error: 'too large' }, 413);
    let payload; try { payload = JSON.parse(raw); } catch { return json({ error: 'bad request' }, 400); }
    const reportedId = String(payload?.objectId || payload?.data?.id || '');
    const reportedStatus = normalizeStatus(payload?.data?.status);

    await ensureSchema(env.DB);
    const payment = await env.DB.prepare('SELECT * FROM checkout_payments WHERE id = ?').bind(paymentId).first();
    if (!payment || !payment.provider_id) return ok(); // nada a fazer; evita reenvios infinitos
    if (reportedId && reportedId !== payment.provider_id) return json({ error: 'mismatch' }, 409);

    const eventId = await sha256(`evt:${payment.provider_id}:${reportedStatus || 'unknown'}:${raw.length}:${await sha256(raw)}`);
    const seen = await env.DB.prepare('SELECT 1 FROM checkout_webhook_events WHERE id = ?').bind(eventId).first();
    if (seen) return ok();

    // Fonte da verdade: consulta direta na API da HyperCash.
    const tx = unwrapTransaction(await hypercash(env, '/api/user/transactions/' + encodeURIComponent(payment.provider_id), { timeoutMs: 10000 }));
    if (!tx) return json({ error: 'retry' }, 502);
    let result;
    try { result = await applyTransaction(env.DB, payment, tx); }
    catch (err) { result = { changed: false, status: 'REJECTED:' + (err && err.message) }; }
    await env.DB.prepare('INSERT OR IGNORE INTO checkout_webhook_events (id, provider_id, reported_status, result) VALUES (?,?,?,?)')
      .bind(eventId, payment.provider_id, reportedStatus, String(result.status).slice(0, 80)).run();
    if (result.status === 'PAID') { const job = reportPaidOrder(env, payment.order_id); if (waitUntil) waitUntil(job); else await job; }
    return ok();
  } catch (err) {
    console.error('webhook_error', err && err.message);
    return json({ error: 'retry' }, 500); // erro temporário: permite novo envio
  }
}
