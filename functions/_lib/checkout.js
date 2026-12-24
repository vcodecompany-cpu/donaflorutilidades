// Núcleo do checkout próprio Dona Flora + HyperCash (white label FastSoft).
// Documentação: https://docs.hypercash.com.br/en/docs/intro/getting-started
// Nunca registre em log dados de cartão, CPF, token do cartão ou a chave secreta.

export const API_BASE = 'https://api.hypercashbrasil.com.br';

import { getProduct, getOffer } from './products.js';

// Preços oficiais em centavos ficam em products.js. O navegador nunca define o valor cobrado.
// Parcelamento sem juros oferecido ao cliente (decisão comercial; ajuste aqui).
export const MAX_INSTALLMENTS = Object.freeze({ 1: 1, 2: 1, 3: 1 });
export const METHODS = Object.freeze(['PIX', 'CREDIT_CARD', 'BOLETO']);
export const PIX_EXPIRES_IN_DAYS = 1;

// Status documentados no webhook de transação.
export const GATEWAY_STATUSES = Object.freeze(['PROCESSING', 'WAITING_PAYMENT', 'IN_ANALYSIS', 'AUTHORIZED', 'PAID', 'IN_PROTEST', 'REFUNDED', 'CHARGEDBACK', 'REFUSED', 'CANCELED']);
const FINAL = new Set(['PAID', 'REFUSED', 'CANCELED', 'REFUNDED', 'CHARGEDBACK', 'IN_PROTEST']);
const OPEN = new Set(['CREATING', 'UNKNOWN', 'PROCESSING', 'WAITING_PAYMENT', 'IN_ANALYSIS', 'AUTHORIZED']);
// Transições aceitas a partir de cada status local (evita voltar de PAID para pendente, etc.).
const NEXT = {
  CREATING: GATEWAY_STATUSES, UNKNOWN: GATEWAY_STATUSES,
  PROCESSING: ['AUTHORIZED', 'REFUSED', 'CANCELED', 'PAID', 'WAITING_PAYMENT', 'IN_ANALYSIS'],
  WAITING_PAYMENT: ['PAID', 'CANCELED', 'REFUSED', 'IN_ANALYSIS'],
  IN_ANALYSIS: ['PAID', 'CANCELED', 'REFUSED', 'AUTHORIZED'],
  AUTHORIZED: ['PAID', 'CANCELED', 'REFUSED'],
  PAID: ['REFUNDED', 'IN_PROTEST', 'CHARGEDBACK'],
  IN_PROTEST: ['REFUNDED', 'CHARGEDBACK'],
  REFUSED: [], CANCELED: [], REFUNDED: [], CHARGEDBACK: [],
};
export function canTransition(from, to) {
  if (from === to) return false;
  return (NEXT[from] || []).includes(to);
}
export function isOpen(status) { return OPEN.has(status); }
export function isFinal(status) { return FINAL.has(status); }
export function normalizeStatus(s) {
  const v = String(s || '').trim().toUpperCase();
  return GATEWAY_STATUSES.includes(v) ? v : null;
}

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

// ---------------- banco D1 ----------------
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS checkout_orders (
    id TEXT PRIMARY KEY,
    idempotency_hash TEXT NOT NULL UNIQUE,
    access_hash TEXT NOT NULL,
    product_id TEXT NOT NULL DEFAULT 'mini-mop',
    product_name TEXT,
    kit INTEGER NOT NULL CHECK (kit IN (1,2,3)),
    quantity INTEGER,
    unit_price INTEGER,
    amount INTEGER NOT NULL CHECK (amount > 0),
    method TEXT NOT NULL CHECK (method IN ('PIX','CREDIT_CARD','BOLETO')),
    installments INTEGER NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 3),
    status TEXT NOT NULL DEFAULT 'PENDING',
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_cpf TEXT NOT NULL,
    shipping_json TEXT NOT NULL,
    ip_hash TEXT,
    client_ip TEXT,
    tracking_json TEXT,
    utmify_state TEXT,
    utmify_pending TEXT,
    utmify_attempt_at TEXT,
    utmify_error TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE TABLE IF NOT EXISTS checkout_payments (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES checkout_orders(id),
    method TEXT NOT NULL CHECK (method IN ('PIX','CREDIT_CARD','BOLETO')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    status TEXT NOT NULL DEFAULT 'CREATING',
    provider_id TEXT UNIQUE,
    pix_qrcode TEXT,
    pix_expires_at TEXT,
    boleto_url TEXT,
    boleto_digitable_line TEXT,
    boleto_barcode TEXT,
    boleto_expires_at TEXT,
    card_brand TEXT,
    card_last_digits TEXT,
    refused_reason TEXT,
    paid_at TEXT,
    last_checked_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  // Um único pagamento em aberto ou pago por pedido: bloqueia cobrança duplicada mesmo com requisições simultâneas.
  `CREATE UNIQUE INDEX IF NOT EXISTS checkout_payments_one_active
    ON checkout_payments(order_id) WHERE status IN ('CREATING','UNKNOWN','PROCESSING','WAITING_PAYMENT','IN_ANALYSIS','AUTHORIZED','PAID')`,
  `CREATE INDEX IF NOT EXISTS checkout_orders_ip_idx ON checkout_orders(ip_hash, created_at)`,
  `CREATE INDEX IF NOT EXISTS checkout_orders_cpf_idx ON checkout_orders(customer_cpf, created_at)`,
  `CREATE INDEX IF NOT EXISTS checkout_orders_product_idx ON checkout_orders(product_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS checkout_webhook_events (
    id TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL,
    reported_status TEXT,
    result TEXT,
    received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
];
const schemaReady = new WeakSet();
export async function ensureSchema(db) {
  if (!db) throw new HttpError(503, 'Banco de dados indisponível.');
  if (schemaReady.has(db)) return;
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  schemaReady.add(db);
}

// ---------------- utilidades ----------------
const enc = new TextEncoder();
export function b64url(bytes) {
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function randomToken(n = 32) { return b64url(crypto.getRandomValues(new Uint8Array(n))); }
export async function sha256(text) {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))));
}
async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode('donaflora-webhook-v1:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function webhookSignature(secret, paymentId) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(paymentId));
  return b64url(new Uint8Array(sig));
}
export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
export const digits = (v) => String(v ?? '').replace(/\D/g, '');
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}
export function paymentsEnabled(env) {
  return String(env.PAYMENTS_ENABLED || '').trim().toLowerCase() === 'true'
    && Boolean(env.HYPERCASH_SECRET_KEY && env.HYPERCASH_PUBLIC_KEY && env.DB);
}
export function enabledMethods(env) {
  const list = String(env.PAYMENT_METHODS || 'PIX,CREDIT_CARD,BOLETO').toUpperCase().split(',').map((s) => s.trim());
  return METHODS.filter((m) => list.includes(m));
}

// ---------------- validação (servidor) ----------------
export function validCPF(value) {
  const d = digits(value);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (let n = 9; n <= 10; n++) {
    let sum = 0; for (let i = 0; i < n; i++) sum += Number(d[i]) * (n + 1 - i);
    if (((sum * 10) % 11) % 10 !== Number(d[n])) return false;
  }
  return true;
}
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
function clean(v, max) {
  const s = String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.slice(0, max);
}
export function validateCheckout(body, env) {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Requisição inválida.');
  // Pedidos sem produto (página antiga em cache) são do Mini Mop.
  const product = getProduct(body.product);
  if (!product) throw new HttpError(400, 'Produto inválido.');
  const kit = Number(body.kit);
  const offer = getOffer(product, kit);
  if (!offer) throw new HttpError(400, 'Kit inválido.');
  const method = String(body.method || '').toUpperCase();
  if (!METHODS.includes(method)) throw new HttpError(400, 'Forma de pagamento inválida.');
  if (!enabledMethods(env).includes(method)) throw new HttpError(409, method === 'BOLETO' ? 'Boleto indisponível no momento. Pague com Pix ou cartão.' : 'Forma de pagamento indisponível no momento.');
  const key = String(body.idempotencyKey || '');
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(key)) throw new HttpError(400, 'Requisição inválida.');

  const c = body.customer || {}, a = body.address || {};
  const errors = {};
  const name = clean(c.name, 120);
  if (name.split(' ').length < 2 || name.length < 5) errors.name = 'Informe seu nome completo.';
  const email = clean(c.email, 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Informe um e-mail válido.';
  const phone = digits(c.phone);
  if (!/^[1-9][0-9]9[0-9]{8}$/.test(phone)) errors.phone = 'Informe um celular com DDD.';
  const cpf = digits(c.cpf);
  if (!validCPF(cpf)) errors.cpf = 'Informe um CPF válido.';
  const zip = digits(a.cep);
  if (zip.length !== 8) errors.cep = 'Informe um CEP válido.';
  const address = {
    street: clean(a.street, 120), streetNumber: clean(a.number, 20), complement: clean(a.complement, 80),
    zipCode: zip, neighborhood: clean(a.district, 80), city: clean(a.city, 80), state: clean(a.state, 2).toUpperCase(), country: 'br',
  };
  if (!address.street) errors.street = 'Informe a rua.';
  if (!address.streetNumber) errors.number = 'Informe o número.';
  if (!address.neighborhood) errors.district = 'Informe o bairro.';
  if (!address.city) errors.city = 'Informe a cidade.';
  if (!UFS.includes(address.state)) errors.state = 'Informe a UF.';

  let installments = 1, cardToken = null;
  if (method === 'CREDIT_CARD') {
    installments = Number(body.card?.installments ?? 1);
    if (!Number.isInteger(installments) || installments < 1 || installments > MAX_INSTALLMENTS[kit]) errors.installments = 'Parcelamento inválido.';
    cardToken = String(body.card?.token || '');
    // Apenas o token do SDK. Qualquer coisa parecida com número de cartão é rejeitada.
    if (!cardToken || cardToken.length > 4096 || /^\d[\d\s]{11,}$/.test(cardToken)) errors.card = 'Não foi possível validar o cartão. Confira os dados.';
    if (body.card && ('number' in body.card || 'cvv' in body.card)) throw new HttpError(400, 'Requisição inválida.');
  }
  if (Object.keys(errors).length) throw new HttpError(422, Object.values(errors)[0], { fields: errors });
  return { product: { id: product.id, name: product.shortName }, offer, kit, amount: offer.amount, method, installments, cardToken, key, customer: { name, email, phone, cpf }, address };
}

// ---------------- HyperCash ----------------
export async function hypercash(env, path, { method = 'GET', body, timeoutMs = 20000 } = {}) {
  if (!env.HYPERCASH_SECRET_KEY) throw new HttpError(503, 'Pagamento não configurado.');
  if (!/^\/api\/user\/transactions(\/[A-Za-z0-9_-]{1,80})?$/.test(path)) throw new Error('Rota da HyperCash não permitida');
  const fetcher = env.__fetch || fetch; // permite simular nos testes
  let res;
  try {
    res = await fetcher(API_BASE + path, {
      method,
      redirect: 'error',
      headers: {
        Authorization: 'Basic ' + btoa('x:' + env.HYPERCASH_SECRET_KEY),
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const e = new Error('GATEWAY_NETWORK'); e.uncertain = true; throw e;
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) {
    const e = new Error('GATEWAY_HTTP_' + res.status);
    e.httpStatus = res.status;
    e.uncertain = res.status >= 500;
    e.gatewayMessage = typeof data?.message === 'string' ? data.message.slice(0, 200) : (Array.isArray(data?.message) ? data.message.join('; ').slice(0, 200) : null);
    throw e;
  }
  return data;
}
// A documentação não publica o envelope da resposta; aceita o objeto direto ou dentro de "data".
export function unwrapTransaction(payload) {
  if (payload && typeof payload === 'object') {
    if (payload.id && (payload.status || payload.amount !== undefined)) return payload;
    if (payload.data && typeof payload.data === 'object' && payload.data.id) return payload.data;
  }
  return null;
}
function meta(tx) {
  const m = tx && tx.metadata;
  if (m && typeof m === 'string') { try { return JSON.parse(m) || {}; } catch { return {}; } }
  return m && typeof m === 'object' ? m : {};
}

export function transactionView(tx) {
  return {
    providerId: String(tx.id),
    status: normalizeStatus(tx.status),
    amount: Number(tx.amount),
    paidAt: tx.paidAt || null,
    pixQrcode: tx.pix?.qrcode || null,
    pixExpiresAt: tx.pix?.expirationDate || null,
    boletoUrl: tx.boleto?.url || null,
    boletoDigitableLine: tx.boleto?.digitableLine || null,
    boletoBarcode: tx.boleto?.barcode || null,
    boletoExpiresAt: tx.boleto?.expirationDate || null,
    cardBrand: tx.card?.brand ? String(tx.card.brand).slice(0, 20) : null,
    cardLastDigits: tx.card?.lastDigits ? digits(tx.card.lastDigits).slice(-4) : null,
    refusedReason: typeof tx.refusedReason === 'string' ? tx.refusedReason.slice(0, 200) : null,
    orderRef: meta(tx).order_id || meta(tx).orderId || null,
    paymentRef: meta(tx).payment_id || null,
  };
}
export function buildTransaction({ v, orderId, paymentId, ip, postbackUrl }) {
  const body = {
    amount: v.amount,
    paymentMethod: v.method,
    customer: {
      name: v.customer.name,
      email: v.customer.email,
      phone: v.customer.phone,
      document: { number: v.customer.cpf, type: 'CPF' },
    },
    shipping: { fee: 0, address: v.address },
    items: [{ title: v.offer.title, unitPrice: v.amount, quantity: 1, tangible: true, externalRef: v.offer.externalRef }],
    traceable: true,
    postbackUrl,
    metadata: { order_id: orderId, payment_id: paymentId },
  };
  if (ip) body.ip = ip;
  if (v.method === 'PIX') body.pix = { expiresInDays: PIX_EXPIRES_IN_DAYS };
  if (v.method === 'CREDIT_CARD') { body.card = { hash: v.cardToken }; body.installments = v.installments; }
  return body;
}

// Atualiza o pagamento local a partir de uma transação lida da API (fonte da verdade).
export async function applyTransaction(db, payment, tx) {
  const t = transactionView(tx);
  if (t.providerId !== payment.provider_id) throw new Error('Transação não corresponde ao pagamento');
  if (!Number.isFinite(t.amount) || t.amount !== payment.amount) throw new Error('Valor divergente');
  if (t.orderRef && t.orderRef !== payment.order_id) throw new Error('Pedido divergente');
  if (!t.status) return { changed: false, status: payment.status };
  const fields = {
    pix_qrcode: t.pixQrcode, pix_expires_at: t.pixExpiresAt, boleto_url: t.boletoUrl, boleto_digitable_line: t.boletoDigitableLine,
    boleto_barcode: t.boletoBarcode, boleto_expires_at: t.boletoExpiresAt, card_brand: t.cardBrand, card_last_digits: t.cardLastDigits,
  };
  const sets = [], vals = [];
  for (const [k, val] of Object.entries(fields)) if (val) { sets.push(`${k} = COALESCE(${k}, ?)`); vals.push(val); }
  let changed = false;
  if (canTransition(payment.status, t.status)) {
    sets.push('status = ?'); vals.push(t.status); changed = true;
    if (t.status === 'PAID') { sets.push('paid_at = ?'); vals.push(t.paidAt || new Date().toISOString()); }
    if (t.status === 'REFUSED' && t.refusedReason) { sets.push('refused_reason = ?'); vals.push(t.refusedReason); }
  }
  sets.push("last_checked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')", "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')");
  // A cláusula de status protege contra corrida: só altera se o status ainda for o que lemos.
  await db.prepare(`UPDATE checkout_payments SET ${sets.join(', ')} WHERE id = ? AND status = ?`).bind(...vals, payment.id, payment.status).run();
  if (changed) await syncOrderStatus(db, payment.order_id, t.status);
  return { changed, status: changed ? t.status : payment.status };
}
export async function syncOrderStatus(db, orderId, paymentStatus) {
  const map = { PAID: 'PAID', REFUSED: 'PAYMENT_FAILED', CANCELED: 'CANCELED', REFUNDED: 'REFUNDED', CHARGEDBACK: 'CHARGEDBACK', IN_PROTEST: 'IN_PROTEST' };
  const st = map[paymentStatus] || 'PENDING';
  await db.prepare("UPDATE checkout_orders SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(st, orderId).run();
}

// O que o navegador pode ver sobre um pagamento (sem dados pessoais).
export function publicPayment(p) {
  const out = { method: p.method, status: p.status, amount: p.amount, approved: p.status === 'PAID' };
  if (p.method === 'PIX') out.pix = { qrcode: p.pix_qrcode, expiresAt: p.pix_expires_at };
  if (p.method === 'BOLETO') out.boleto = { url: p.boleto_url, digitableLine: p.boleto_digitable_line, barcode: p.boleto_barcode, expiresAt: p.boleto_expires_at };
  if (p.method === 'CREDIT_CARD') out.card = { brand: p.card_brand, lastDigits: p.card_last_digits };
  if (p.status === 'REFUSED') out.message = 'Pagamento recusado pelo emissor do cartão. Confira os dados ou tente outro cartão.';
  return out;
}
