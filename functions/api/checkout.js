// POST /api/checkout — cria o pedido e a cobrança na HyperCash.
// Recebe apenas o token do cartão gerado pelo SDK no navegador; nunca dados brutos.
import {
  HttpError, json, ensureSchema, validateCheckout, paymentsEnabled, sha256, randomToken, webhookSignature,
  hypercash, unwrapTransaction, transactionView, buildTransaction, applyTransaction, publicPayment,
} from '../_lib/checkout.js';
import { cleanTracking, reportPaidOrder, reportPendingOrder } from '../_lib/utmify.js';

const MAX_BODY = 16 * 1024;
const IP_LIMIT = 8;     // pedidos por IP a cada 15 minutos
const CPF_CARD_LIMIT = 4; // tentativas de cartão por CPF a cada hora (contra teste de cartões)

export async function onRequestPost({ request, env, waitUntil }) {
  try {
    if (!paymentsEnabled(env)) throw new HttpError(503, 'Pagamento ainda não disponível. Nenhuma cobrança foi criada.');
    const origin = request.headers.get('Origin');
    const self = new URL(request.url);
    if (origin && origin !== self.origin) throw new HttpError(403, 'Origem não permitida.');
    if (!(request.headers.get('Content-Type') || '').includes('application/json')) throw new HttpError(415, 'Requisição inválida.');
    const raw = await request.text();
    if (raw.length > MAX_BODY) throw new HttpError(413, 'Requisição inválida.');
    let body; try { body = JSON.parse(raw); } catch { throw new HttpError(400, 'Requisição inválida.'); }

    const v = validateCheckout(body, env);
    const db = env.DB;
    await ensureSchema(db);

    const ip = request.headers.get('CF-Connecting-IP') || '';
    const ipHash = ip ? await sha256('ip:' + ip) : null;
    const idemHash = await sha256('idem:' + v.key);

    // Mesma tentativa repetida (clique duplo, rede caiu): devolve o pagamento já criado, sem nova cobrança.
    const existing = await db.prepare('SELECT o.id AS order_id, p.* FROM checkout_orders o LEFT JOIN checkout_payments p ON p.order_id = o.id WHERE o.idempotency_hash = ? ORDER BY p.created_at DESC LIMIT 1').bind(idemHash).first();
    if (existing) {
      if (!existing.id || existing.status === 'CREATING') throw new HttpError(409, 'Seu pedido já está sendo processado. Aguarde alguns segundos.');
      const accessToken = randomToken();
      await db.prepare('UPDATE checkout_orders SET access_hash = ? WHERE id = ?').bind(await sha256('acc:' + accessToken), existing.order_id).run();
      return json({ orderId: existing.order_id, accessToken, payment: publicPayment(existing), replay: true });
    }

    if (ipHash) {
      const r = await db.prepare("SELECT COUNT(*) AS n FROM checkout_orders WHERE ip_hash = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')").bind(ipHash).first();
      if (r && r.n >= IP_LIMIT) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
    }
    if (v.method === 'CREDIT_CARD') {
      const r = await db.prepare("SELECT COUNT(*) AS n FROM checkout_orders WHERE customer_cpf = ? AND method = 'CREDIT_CARD' AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-60 minutes')").bind(v.customer.cpf).first();
      if (r && r.n >= CPF_CARD_LIMIT) throw new HttpError(429, 'Muitas tentativas com cartão. Tente mais tarde ou pague com Pix.');
      const busy = await db.prepare("SELECT 1 FROM checkout_payments p JOIN checkout_orders o ON o.id = p.order_id WHERE o.customer_cpf = ? AND p.method = 'CREDIT_CARD' AND p.status IN ('CREATING','UNKNOWN','PROCESSING') AND p.created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes') LIMIT 1").bind(v.customer.cpf).first();
      if (busy) throw new HttpError(409, 'Já existe um pagamento com cartão em processamento. Aguarde o resultado.');
    }

    const orderId = 'DF' + Date.now().toString(36).toUpperCase() + randomToken(6).replace(/[-_]/g, 'x').slice(0, 6).toUpperCase();
    const paymentId = 'pay_' + randomToken(16);
    const accessToken = randomToken();

    try {
      await db.batch([
        db.prepare(`INSERT INTO checkout_orders (id, idempotency_hash, access_hash, product_id, product_name, kit, quantity, unit_price, amount, method, installments, customer_name, customer_email, customer_phone, customer_cpf, shipping_json, ip_hash, client_ip, tracking_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(orderId, idemHash, await sha256('acc:' + accessToken), v.product.id, v.product.name, v.kit, v.offer.qty, v.offer.unitPrice, v.amount, v.method, v.installments,
          v.customer.name, v.customer.email, v.customer.phone, v.customer.cpf, JSON.stringify(v.address), ipHash, ip ? ip.slice(0, 64) : null, JSON.stringify(cleanTracking(body.tracking, true))),
        db.prepare("INSERT INTO checkout_payments (id, order_id, method, amount, status) VALUES (?,?,?,?, 'CREATING')").bind(paymentId, orderId, v.method, v.amount),
      ]);
    } catch (err) {
      if (/UNIQUE/i.test(String(err && err.message))) throw new HttpError(409, 'Seu pedido já está sendo processado. Aguarde alguns segundos.');
      throw err;
    }

    const postbackUrl = `${self.origin}/api/webhooks/hypercash?p=${encodeURIComponent(paymentId)}&s=${await webhookSignature(env.HYPERCASH_SECRET_KEY, paymentId)}`;
    const txBody = buildTransaction({ v, orderId, paymentId, ip, postbackUrl });

    let tx;
    try {
      tx = unwrapTransaction(await hypercash(env, '/api/user/transactions', { method: 'POST', body: txBody, timeoutMs: 25000 }));
      if (!tx) { const e = new Error('GATEWAY_BAD_RESPONSE'); e.uncertain = true; throw e; }
    } catch (err) {
      if (err.uncertain) {
        // Não sabemos se a cobrança foi criada: bloqueia nova tentativa deste pedido e não repete o POST.
        await db.prepare("UPDATE checkout_payments SET status = 'UNKNOWN', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(paymentId).run();
        throw new HttpError(502, 'Não conseguimos confirmar o pagamento agora. Não tente pagar de novo: aguarde alguns minutos ou fale com a gente. Pedido ' + orderId + '.');
      }
      // Recusado pela API (dados inválidos, método não habilitado etc.): nada foi cobrado.
      await db.prepare("UPDATE checkout_payments SET status = 'REFUSED', refused_reason = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(err.gatewayMessage || err.message, paymentId).run();
      await db.prepare("UPDATE checkout_orders SET status = 'PAYMENT_FAILED' WHERE id = ?").bind(orderId).run();
      const msg = v.method === 'BOLETO' ? 'Boleto indisponível no momento. Pague com Pix ou cartão. Nenhuma cobrança foi criada.'
        : v.method === 'CREDIT_CARD' ? 'Não foi possível processar o cartão. Confira os dados ou tente outro cartão. Nenhuma cobrança foi criada.'
          : 'Não foi possível gerar o Pix agora. Tente de novo em instantes. Nenhuma cobrança foi criada.';
      throw new HttpError(422, msg);
    }

    const t = transactionView(tx);
    await db.prepare("UPDATE checkout_payments SET provider_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(t.providerId, paymentId).run();
    const payment = { id: paymentId, order_id: orderId, method: v.method, amount: v.amount, status: 'CREATING', provider_id: t.providerId };
    try {
      await applyTransaction(db, payment, tx);
    } catch (err) {
      // Valor ou pedido divergente na resposta: não confiamos nela; o status fica pendente até a consulta direta.
      await db.prepare("UPDATE checkout_payments SET status = 'UNKNOWN' WHERE id = ?").bind(paymentId).run();
    }
    const saved = await db.prepare('SELECT * FROM checkout_payments WHERE id = ?').bind(paymentId).first();
    const job = saved.status === 'PAID' ? reportPaidOrder(env, orderId) : saved.status === 'WAITING_PAYMENT' ? reportPendingOrder(env, orderId) : null;
    if (job) { if (waitUntil) waitUntil(job); else await job; }
    return json({ orderId, accessToken, payment: publicPayment(saved) }, 201);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message, ...(err.extra || {}) }, err.status);
    console.error('checkout_error', err && err.message);
    return json({ error: 'Não foi possível concluir agora. Aguarde alguns minutos antes de tentar de novo.' }, 500);
  }
}
