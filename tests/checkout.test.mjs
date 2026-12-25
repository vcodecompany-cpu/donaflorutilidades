// Testes do backend do checkout. Rodar: node --test tests/
// Usa SQLite em memória no lugar do D1 e uma HyperCash simulada (nenhuma chamada real).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost as checkout } from '../functions/api/checkout.js';
import { onRequestGet as orderStatus } from '../functions/api/orders/[id].js';
import { onRequestPost as webhook } from '../functions/api/webhooks/hypercash.js';
import { onRequestGet as config } from '../functions/api/payments/config.js';
import { webhookSignature, canTransition, validCPF } from '../functions/_lib/checkout.js';

class D1 {
  constructor() { this.db = new DatabaseSync(':memory:'); }
  prepare(sql) { return new Stmt(this, sql, []); }
  async batch(stmts) {
    this.db.exec('BEGIN');
    try { const out = []; for (const s of stmts) out.push(await s.run()); this.db.exec('COMMIT'); return out; }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
}
class Stmt {
  constructor(d1, sql, params) { this.d1 = d1; this.sql = sql; this.params = params; }
  bind(...p) { return new Stmt(this.d1, this.sql, p); }
  async first() { const r = this.d1.db.prepare(this.sql).get(...this.params); return r ? { ...r } : null; }
  async all() { return { results: this.d1.db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })) }; }
  async run() { const i = this.d1.db.prepare(this.sql).run(...this.params); return { meta: { changes: i.changes } }; }
}

const SECRET = 'sk_test_SECRET_never_leak';
const ORIGIN = 'https://preview.donaflorautilidades.pages.dev';
const QR = '00020101021226870014br.gov.bcb.pix2565qrcode.exemplo.com.br/pix/v2/abc5204000053039865406059.905802BR6304ABCD';

function gateway() {
  const g = { calls: [], txs: new Map(), next: null, delay: 0 };
  g.fetch = async (url, init) => {
    g.calls.push({ url, init });
    assert.equal(init.headers.Authorization, 'Basic ' + btoa('x:' + SECRET));
    if (g.delay) await new Promise((r) => setTimeout(r, g.delay));
    const path = new URL(url).pathname;
    if (init.method === 'POST' && path === '/api/user/transactions') {
      if (g.next) { const n = g.next; g.next = null; return n(JSON.parse(init.body)); }
      const body = JSON.parse(init.body);
      const id = 'tx_' + (g.txs.size + 1);
      const tx = { id, amount: body.amount, status: body.paymentMethod === 'CREDIT_CARD' ? 'PROCESSING' : 'WAITING_PAYMENT', metadata: body.metadata };
      assert.equal(body.externalRef, undefined, 'externalRef no nível principal é recusado pela API');
      if (body.paymentMethod === 'PIX') tx.pix = { qrcode: QR, expirationDate: new Date(Date.now() + 86400e3).toISOString() };
      if (body.paymentMethod === 'BOLETO') tx.boleto = { url: 'https://boleto.example/1', digitableLine: '34191.79001 01043.510047 91020.150008 1 96610000005990', barcode: '3419', expirationDate: '2026-12-30' };
      g.txs.set(id, tx);
      return Response.json(tx);
    }
    const m = path.match(/^\/api\/user\/transactions\/(.+)$/);
    if (init.method === 'GET' && m) { const tx = g.txs.get(m[1]); return tx ? Response.json(tx) : new Response('{}', { status: 404 }); }
    return new Response('{}', { status: 404 });
  };
  return g;
}
function setup(over = {}) {
  const g = gateway();
  const env = { DB: new D1(), HYPERCASH_SECRET_KEY: SECRET, HYPERCASH_PUBLIC_KEY: 'pk_test', PAYMENTS_ENABLED: 'true', __fetch: g.fetch, ...over };
  return { env, g };
}
let n = 0;
function body(over = {}) {
  return {
    kit: 3, method: 'PIX', idempotencyKey: 'key_' + (++n).toString().padStart(24, '0'),
    customer: { name: 'Maria Aparecida Silva', email: 'maria@example.com', phone: '(41) 99999-8888', cpf: '529.982.247-25' },
    address: { cep: '83005-170', street: 'Rua Doutor Motta Junior', number: '1151', complement: '', district: 'Centro', city: 'São José dos Pinhais', state: 'PR' },
    ...over,
  };
}
const post = (env, b, ip = '200.1.1.' + (n % 250)) => checkout({ env, request: new Request(ORIGIN + '/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': ip }, body: JSON.stringify(b) }) });
const status = (env, id, tok) => orderStatus({ env, params: { id }, request: new Request(ORIGIN + '/api/orders/' + id, { headers: { Authorization: 'Bearer ' + tok } }) });
async function hook(env, paymentId, payload, sig) {
  const s = sig ?? await webhookSignature(SECRET, paymentId);
  return webhook({ env, request: new Request(`${ORIGIN}/api/webhooks/hypercash?p=${paymentId}&s=${s}`, { method: 'POST', body: JSON.stringify(payload) }) });
}
const paymentRow = (env, orderId) => env.DB.db.prepare('SELECT * FROM checkout_payments WHERE order_id = ?').get(orderId);

test('preço é calculado no servidor e o valor do navegador é ignorado', async () => {
  const { env, g } = setup();
  const res = await post(env, { ...body({ kit: 2 }), amount: 1, price: 1 });
  assert.equal(res.status, 201);
  const sent = JSON.parse(g.calls[0].init.body);
  assert.equal(sent.amount, 4700);
  assert.equal(sent.items[0].unitPrice, 4700);
  assert.equal(sent.paymentMethod, 'PIX');
  assert.deepEqual(sent.pix, { expiresInDays: 1 });
  assert.equal(sent.customer.document.type, 'CPF');
  assert.equal(sent.customer.document.number, '52998224725');
  assert.match(sent.postbackUrl, /^https:\/\/preview\.donaflorautilidades\.pages\.dev\/api\/webhooks\/hypercash\?p=pay_/);
});

test('Pix devolve QR Code e não expõe dados pessoais nem a chave', async () => {
  const { env } = setup();
  const res = await post(env, body());
  const text = await res.text(); const r = JSON.parse(text);
  assert.equal(r.payment.method, 'PIX');
  assert.equal(r.payment.status, 'WAITING_PAYMENT');
  assert.equal(r.payment.pix.qrcode, QR);
  assert.equal(r.payment.amount, 5990);
  for (const leak of [SECRET, '52998224725', 'maria@example.com', 'Motta']) assert.ok(!text.includes(leak), 'vazou ' + leak);
});

test('validação no servidor', async () => {
  const { env, g } = setup();
  assert.equal((await post(env, body({ customer: { ...body().customer, cpf: '111.111.111-11' } }))).status, 422);
  assert.equal((await post(env, body({ kit: 4 }))).status, 400);
  assert.equal((await post(env, body({ method: 'DINHEIRO' }))).status, 400);
  assert.equal((await post(env, body({ method: 'CREDIT_CARD', card: { number: '4111111111111111', cvv: '123', token: 'x' } }))).status, 400);
  assert.equal((await post(env, body({ kit: 1, method: 'CREDIT_CARD', card: { token: 'card_tok', installments: 2 } }))).status, 422);
  assert.equal((await post(env, body({ kit: 3, method: 'CREDIT_CARD', card: { token: 'card_tok3', installments: 3 } }))).status, 422);
  assert.equal((await post(env, body({ method: 'CREDIT_CARD', card: { token: '4111 1111 1111 1111', installments: 1 } }))).status, 422);
  assert.equal(g.calls.length, 0, 'nenhuma chamada ao gateway com dados inválidos');
  assert.ok(validCPF('52998224725') && !validCPF('12345678900'));
});

test('pagamentos desligados não criam cobrança', async () => {
  const { env, g } = setup({ PAYMENTS_ENABLED: 'false' });
  const res = await post(env, body());
  assert.equal(res.status, 503);
  assert.equal(g.calls.length, 0);
  const c = await (await config({ env })).json();
  assert.equal(c.enabled, false); assert.equal(c.publicKey, null);
});

test('mesma tentativa repetida não gera segunda cobrança', async () => {
  const { env, g } = setup();
  const b = body();
  const a = await (await post(env, b)).json();
  const again = await post(env, b);
  const r2 = await again.json();
  assert.equal(r2.orderId, a.orderId); assert.equal(r2.replay, true);
  assert.equal(g.calls.filter((c) => c.init.method === 'POST').length, 1);
});

test('cliques simultâneos com a mesma chave: uma cobrança só', async () => {
  const { env, g } = setup(); g.delay = 30;
  const b = body();
  const results = await Promise.all([post(env, b), post(env, b), post(env, b)]);
  const codes = results.map((r) => r.status).sort();
  assert.equal(codes.filter((c) => c === 201).length, 1);
  assert.equal(g.calls.filter((c) => c.init.method === 'POST').length, 1);
});

test('timeout do gateway: status desconhecido e sem nova tentativa automática', async () => {
  const { env, g } = setup();
  g.next = () => { throw new TypeError('network'); };
  const b = body();
  const res = await post(env, b);
  assert.equal(res.status, 502);
  const order = env.DB.db.prepare('SELECT id FROM checkout_orders').get();
  assert.equal(paymentRow(env, order.id).status, 'UNKNOWN');
  const again = await post(env, b);
  assert.notEqual(again.status, 201);
  assert.equal(g.calls.filter((c) => c.init.method === 'POST').length, 1);
});

test('resposta embrulhada em "data" também é aceita', async () => {
  const { env, g } = setup();
  g.next = (b) => { const tx = { id: 'tx_w', amount: b.amount, status: 'WAITING_PAYMENT', pix: { qrcode: QR } }; g.txs.set('tx_w', tx); return Response.json({ data: tx }); };
  const r = await (await post(env, body())).json();
  assert.equal(r.payment.pix.qrcode, QR);
});

test('gateway recusa a criação (ex.: boleto não habilitado): nada cobrado e mensagem clara', async () => {
  const { env, g } = setup();
  g.next = () => Response.json({ message: 'Método não habilitado' }, { status: 400 });
  const res = await post(env, body({ method: 'BOLETO' }));
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /Boleto indisponível/);
});

test('boleto gerado mostra linha digitável e link', async () => {
  const { env } = setup();
  const r = await (await post(env, body({ method: 'BOLETO' }))).json();
  assert.match(r.payment.boleto.digitableLine, /^34191/);
  assert.equal(r.payment.boleto.url, 'https://boleto.example/1');
});

test('cartão: só o token vai ao gateway, com parcelas', async () => {
  const { env, g } = setup();
  const r = await (await post(env, body({ method: 'CREDIT_CARD', card: { token: 'card_Xy9mL4kNpQ8vR7sW', installments: 1 } }))).json();
  const sent = JSON.parse(g.calls[0].init.body);
  assert.deepEqual(sent.card, { hash: 'card_Xy9mL4kNpQ8vR7sW' });
  assert.equal(sent.installments, 1);
  assert.equal(sent.paymentMethod, 'CREDIT_CARD');
  assert.equal(r.payment.status, 'PROCESSING');
});

test('cartão recusado: status REFUSED e nova tentativa permitida com outra chave', async () => {
  const { env, g } = setup();
  g.next = (b) => { const tx = { id: 'tx_r', amount: b.amount, status: 'REFUSED', refusedReason: 'Saldo' }; g.txs.set('tx_r', tx); return Response.json(tx); };
  const r = await (await post(env, body({ method: 'CREDIT_CARD', card: { token: 'card_a', installments: 1 } }))).json();
  assert.equal(r.payment.status, 'REFUSED'); assert.equal(r.payment.approved, false);
  assert.ok(r.payment.message);
  const r2 = await post(env, body({ method: 'CREDIT_CARD', card: { token: 'card_b', installments: 1 } }));
  assert.equal(r2.status, 201);
});

test('limite de tentativas de cartão por CPF (contra teste de cartões roubados)', async () => {
  const { env, g } = setup();
  let last;
  for (let i = 0; i < 6; i++) {
    g.next = (b) => { const id = 'tx_l' + i; const tx = { id, amount: b.amount, status: 'REFUSED' }; g.txs.set(id, tx); return Response.json(tx); };
    last = await post(env, body({ method: 'CREDIT_CARD', card: { token: 'card_' + i, installments: 1 } }), '10.0.0.' + i);
  }
  assert.equal(last.status, 429);
});

test('webhook: assinatura inválida é rejeitada', async () => {
  const { env } = setup();
  const r = await (await post(env, body())).json();
  const pay = paymentRow(env, r.orderId);
  assert.equal((await hook(env, pay.id, { objectId: pay.provider_id, data: { status: 'PAID' } }, 'errado')).status, 403);
  assert.equal(paymentRow(env, r.orderId).status, 'WAITING_PAYMENT');
});

test('webhook não confia no conteúdo: confirma na API antes de aprovar', async () => {
  const { env, g } = setup();
  const r = await (await post(env, body())).json();
  const pay = paymentRow(env, r.orderId);
  // payload diz "paid", mas a API ainda diz WAITING_PAYMENT
  assert.equal((await hook(env, pay.id, { objectId: pay.provider_id, data: { id: pay.provider_id, status: 'paid', amount: 5990 } })).status, 200);
  assert.equal(paymentRow(env, r.orderId).status, 'WAITING_PAYMENT');
  // agora a API confirma
  g.txs.get(pay.provider_id).status = 'PAID'; g.txs.get(pay.provider_id).paidAt = '2026-12-24T10:00:00Z';
  assert.equal((await hook(env, pay.id, { objectId: pay.provider_id, data: { id: pay.provider_id, status: 'PAID' } })).status, 200);
  const row = paymentRow(env, r.orderId);
  assert.equal(row.status, 'PAID'); assert.equal(row.paid_at, '2026-12-24T10:00:00Z');
  assert.equal(env.DB.db.prepare('SELECT status FROM checkout_orders WHERE id=?').get(r.orderId).status, 'PAID');
  // repetido: idempotente
  const calls = g.calls.length;
  await hook(env, pay.id, { objectId: pay.provider_id, data: { id: pay.provider_id, status: 'PAID' } });
  assert.equal(g.calls.length, calls, 'evento repetido não consulta de novo');
});

test('webhook com valor divergente na API não aprova', async () => {
  const { env, g } = setup();
  const r = await (await post(env, body())).json();
  const pay = paymentRow(env, r.orderId);
  Object.assign(g.txs.get(pay.provider_id), { status: 'PAID', amount: 100 });
  await hook(env, pay.id, { objectId: pay.provider_id, data: { status: 'PAID' } });
  assert.equal(paymentRow(env, r.orderId).status, 'WAITING_PAYMENT');
});

test('webhook de outra transação é rejeitado', async () => {
  const { env } = setup();
  const r = await (await post(env, body())).json();
  const pay = paymentRow(env, r.orderId);
  assert.equal((await hook(env, pay.id, { objectId: 'tx_999', data: { status: 'PAID' } })).status, 409);
});

test('consulta de status: exige token, confirma na API e não vaza dados', async () => {
  const { env, g } = setup();
  const r = await (await post(env, body())).json();
  assert.equal((await status(env, r.orderId, 'x'.repeat(43))).status, 404);
  const pay = paymentRow(env, r.orderId);
  g.txs.get(pay.provider_id).status = 'PAID';
  env.DB.db.prepare('UPDATE checkout_payments SET last_checked_at = NULL').run();
  const res = await status(env, r.orderId, r.accessToken);
  const text = await res.text();
  assert.equal(JSON.parse(text).payment.approved, true);
  for (const leak of ['52998224725', 'maria@example.com', SECRET]) assert.ok(!text.includes(leak));
});

test('status nunca volta de pago para pendente', () => {
  assert.equal(canTransition('PAID', 'WAITING_PAYMENT'), false);
  assert.equal(canTransition('REFUSED', 'PAID'), false);
  assert.equal(canTransition('WAITING_PAYMENT', 'PAID'), true);
  assert.equal(canTransition('PAID', 'REFUNDED'), true);
});

test('origem diferente é bloqueada', async () => {
  const { env, g } = setup();
  const res = await checkout({ env, request: new Request(ORIGIN + '/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://site-malicioso.com' }, body: JSON.stringify(body()) }) });
  assert.equal(res.status, 403); assert.equal(g.calls.length, 0);
});

// ---------------- UTMify: só vendas pagas, uma vez ----------------
function withUtmify(over = {}, utmifyStatus = 200) {
  const { env, g } = setup({ UTMIFY_API_TOKEN: 'utm_test_token', ...over });
  const sent = [];
  const gw = env.__fetch;
  env.__fetch = async (url, init) => {
    if (String(url).startsWith('https://api.utmify.com.br/')) {
      sent.push({ headers: init.headers, body: JSON.parse(init.body) });
      const st = typeof utmifyStatus === 'function' ? utmifyStatus() : utmifyStatus;
      return new Response('{}', { status: st });
    }
    return gw(url, init);
  };
  return { env, g, sent };
}
const pay = (g, providerId) => { const tx = g.txs.get(providerId); tx.status = 'PAID'; tx.paidAt = '2026-12-24T08:43:37.000Z'; };

test('UTMify: Pix gerado é enviado uma vez como pendente', async () => {
  const { env, sent } = withUtmify();
  const r = await (await post(env, body({ tracking: { utm_source: 'FB', utm_campaign: 'natal|123' } }))).json();
  env.DB.db.prepare("UPDATE checkout_payments SET last_checked_at = NULL").run();
  await status(env, r.orderId, r.accessToken);
  await status(env, r.orderId, r.accessToken);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.status, 'waiting_payment');
  assert.equal(sent[0].body.approvedDate, null);
  assert.equal(sent[0].body.trackingParameters.utm_source, 'FB');
});

test('UTMify: Pix pago é enviado uma única vez, com UTMs e no formato da documentação', async () => {
  const { env, g, sent } = withUtmify();
  const r = await (await post(env, body({ tracking: { utm_source: 'FB', utm_campaign: 'natal|123', utm_medium: 'ads', foo: 'x' } }), '177.10.20.30')).json();
  const p = paymentRow(env, r.orderId);
  pay(g, p.provider_id);
  env.DB.db.prepare("UPDATE checkout_payments SET last_checked_at = NULL").run();
  await status(env, r.orderId, r.accessToken);
  await hook(env, p.id, { objectId: p.provider_id, data: { id: p.provider_id, status: 'PAID' } });
  await status(env, r.orderId, r.accessToken);
  assert.equal(sent.length, 2, 'um pendente + um pago');
  assert.equal(sent[0].body.status, 'waiting_payment');
  assert.equal(sent[0].body.createdAt, sent[1].body.createdAt, 'mesmo createdAt nos dois envios');
  const o = sent[1].body;
  assert.equal(sent[0].headers['x-api-token'], 'utm_test_token');
  assert.equal(o.status, 'paid');
  assert.equal(o.paymentMethod, 'pix');
  assert.equal(o.orderId, r.orderId);
  assert.match(o.createdAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(o.approvedDate, '2026-12-24 08:43:37');
  assert.equal(o.refundedAt, null);
  assert.deepEqual(o.products, [{ id: 'mini-mop-kit-3', name: 'Mini Mop Dobrável — Kit com 3 unidades', planId: null, planName: null, quantity: 1, priceInCents: 5990 }]);
  assert.deepEqual(o.commission, { totalPriceInCents: 5990, gatewayFeeInCents: 0, userCommissionInCents: 5990 });
  assert.deepEqual(o.trackingParameters, { src: null, sck: null, utm_source: 'FB', utm_campaign: 'natal|123', utm_medium: 'ads', utm_content: null, utm_term: null });
  assert.equal(o.customer.document, '52998224725');
  assert.equal(o.customer.ip, '177.10.20.30');
  const row = env.DB.db.prepare('SELECT utmify_state, client_ip FROM checkout_orders WHERE id = ?').get(r.orderId);
  assert.equal(row.utmify_state, 'SENT');
  assert.equal(row.client_ip, null, 'IP apagado depois do envio');
});

test('UTMify: falha no envio é tentada de novo depois, sem duplicar', async () => {
  let st = 500;
  const { env, g, sent } = withUtmify({}, () => st);
  const r = await (await post(env, body())).json();
  const p = paymentRow(env, r.orderId);
  pay(g, p.provider_id);
  await hook(env, p.id, { objectId: p.provider_id, data: { id: p.provider_id, status: 'PAID' } });
  assert.equal(sent.filter((x) => x.body.status === 'paid').length, 1);
  assert.equal(env.DB.db.prepare('SELECT utmify_state FROM checkout_orders').get().utmify_state, 'FAILED');
  st = 200;
  await status(env, r.orderId, r.accessToken);
  await status(env, r.orderId, r.accessToken);
  assert.equal(sent.filter((x) => x.body.status === 'paid').length, 2);
  assert.equal(sent.filter((x) => x.body.status === 'waiting_payment').length, 1, 'pendente não é reenviado depois de pago');
  assert.equal(env.DB.db.prepare('SELECT utmify_state FROM checkout_orders').get().utmify_state, 'SENT');
});

test('UTMify: cartão aprovado na hora é enviado; recusado não', async () => {
  const { env, g, sent } = withUtmify();
  g.next = (b) => { const tx = { id: 'tx_ok', amount: b.amount, status: 'PAID', metadata: b.metadata }; g.txs.set('tx_ok', tx); return Response.json(tx); };
  const ok = await post(env, body({ method: 'CREDIT_CARD', card: { token: 'card_ok', installments: 1 } }));
  assert.equal((await ok.json()).payment.approved, true);
  g.next = (b) => { const tx = { id: 'tx_no', amount: b.amount, status: 'REFUSED' }; g.txs.set('tx_no', tx); return Response.json(tx); };
  await post(env, body({ method: 'CREDIT_CARD', card: { token: 'card_no', installments: 1 } }));
  assert.equal(sent.length, 1, 'cartão: só o pago, nunca pendente nem recusado');
  assert.equal(sent[0].body.paymentMethod, 'credit_card');
  assert.equal(sent[0].body.status, 'paid');
});

test('UTMify: sem token configurado, nada é enviado e o pagamento segue normal', async () => {
  const { env, g, sent } = withUtmify({ UTMIFY_API_TOKEN: '' });
  const r = await (await post(env, body())).json();
  const p = paymentRow(env, r.orderId);
  pay(g, p.provider_id);
  const res = await hook(env, p.id, { objectId: p.provider_id, data: { id: p.provider_id, status: 'PAID' } });
  assert.equal(res.status, 200);
  assert.equal(sent.length, 0);
  assert.equal(paymentRow(env, r.orderId).status, 'PAID');
});

// ---------------- Vários produtos ----------------
test('Prensa de Hambúrguer: preço do servidor, produto certo no pedido e no gateway', async () => {
  const { env, g } = setup();
  for (const [kit, cents] of [[1, 3490], [2, 5490], [3, 6990]]) {
    const r = await (await post(env, body({ product: 'modelador-hamburguer', kit, amount: 1 }))).json();
    assert.equal(r.payment.amount, cents);
    const sent = JSON.parse(g.calls.at(-1).init.body);
    assert.equal(sent.amount, cents);
    assert.equal(sent.items[0].title, `Prensa de Hambúrguer com Pote — Kit com ${kit} unidade${kit > 1 ? 's' : ''}`);
    assert.equal(sent.items[0].externalRef, 'modelador-hamburguer-kit-' + kit);
    const o = env.DB.db.prepare('SELECT product_id, product_name, kit, quantity, unit_price, amount FROM checkout_orders WHERE id = ?').get(r.orderId);
    assert.deepEqual({ ...o }, { product_id: 'modelador-hamburguer', product_name: 'Prensa de Hambúrguer com Pote', kit, quantity: kit, unit_price: Math.round(cents / kit), amount: cents });
  }
});

test('Mini Mop continua igual, inclusive sem informar o produto (página antiga em cache)', async () => {
  const { env, g } = setup();
  const r = await (await post(env, body({ kit: 2 }))).json();
  assert.equal(r.payment.amount, 4700);
  const sent = JSON.parse(g.calls.at(-1).init.body);
  assert.deepEqual(sent.items, [{ title: 'Mini Mop Dobrável — Kit com 2 unidades', unitPrice: 4700, quantity: 1, tangible: true, externalRef: 'mini-mop-kit-2' }]);
  assert.equal(env.DB.db.prepare('SELECT product_id FROM checkout_orders WHERE id = ?').get(r.orderId).product_id, 'mini-mop');
});

test('produto desconhecido é recusado sem cobrança', async () => {
  const { env, g } = setup();
  const res = await post(env, body({ product: 'produto-falso' }));
  assert.equal(res.status, 400);
  assert.equal(g.calls.length, 0);
});

test('config por produto devolve os preços certos', async () => {
  const { env } = setup();
  const c = await (await config({ env, request: new Request(ORIGIN + '/api/payments/config?product=modelador-hamburguer') })).json();
  assert.equal(c.product, 'modelador-hamburguer');
  assert.deepEqual(Object.fromEntries(Object.entries(c.kits).map(([k, v]) => [k, v.amount])), { 1: 3490, 2: 5490, 3: 6990 });
  const m = await (await config({ env, request: new Request(ORIGIN + '/api/payments/config') })).json();
  assert.equal(m.kits[3].amount, 5990);
});

test('UTMify recebe o produto certo da Prensa', async () => {
  const { env, sent } = withUtmify();
  await post(env, body({ product: 'modelador-hamburguer', kit: 2, tracking: { utm_campaign: 'prensa', fbclid: 'abc' } }));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].body.products, [{ id: 'modelador-hamburguer-kit-2', name: 'Prensa de Hambúrguer com Pote — Kit com 2 unidades', planId: null, planName: null, quantity: 1, priceInCents: 5490 }]);
  assert.equal(sent[0].body.trackingParameters.utm_campaign, 'prensa');
  assert.equal('fbclid' in sent[0].body.trackingParameters, false, 'só os campos da documentação da UTMify');
  assert.equal(JSON.parse(env.DB.db.prepare('SELECT tracking_json FROM checkout_orders').get().tracking_json).fbclid, 'abc');
});

// ---------------- Página da Prensa ----------------
import { readFileSync } from 'node:fs';
import { renderProductPage, productRoute } from '../functions/_lib/page.js';
import { getProduct } from '../functions/_lib/products.js';
const TEMPLATE = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('página da Prensa: conteúdo, preços, SEO e nada do Mini Mop', () => {
  const h = renderProductPage(TEMPLATE, getProduct('modelador-hamburguer'));
  assert.match(h, /<title>Prensa de Hambúrguer com Pote — Modele, Empilhe e Congele sem Bagunça \| Dona Flora Utilidades<\/title>/);
  assert.match(h, /<link rel="canonical" href="https:\/\/donaflorautilidades\.pages\.dev\/modelador-hamburguer">/);
  assert.match(h, /og:image" content="https:\/\/donaflorautilidades\.pages\.dev\/modelador-hamburguer\.webp"/);
  assert.match(h, /og:title" content="Prensa de Hambúrguer com Pote — Modele, Empilhe e Congele sem Bagunça"/);
  assert.match(h, /og:description" content="Prepare hambúrgueres uniformes em segundos[^"]*sempre à mão!"/);
  assert.match(h, /<meta name="description" content="Prepare hambúrgueres uniformes em segundos[^"]*sempre à mão!">/);
  assert.match(h, /<h1 id="product-name">Prensa de Hambúrguer com Pote — Modele, Empilhe e Congele sem Bagunça<\/h1>/);
  for (const p of ['R$ 34,90', 'R$ 54,90', 'R$ 69,90', 'R$ 27,45 cada', 'R$ 23,30 cada', 'Economize R$ 14,90', 'Economize R$ 34,80', '<small>Pra experimentar</small>']) assert.ok(h.includes(p), p);
  assert.match(h, /value="2" checked/);
  assert.equal((h.match(/<span class="tag">/g) || []).length, 2, '1 Prensa sem selo, como o Mini Mop');
  assert.equal(h.includes('mini-mop.webp'), false);
  assert.equal(/Mini Mop/i.test(h), false);
  // Mesmos scripts de rastreamento e checkout, uma vez só.
  assert.equal(h.split('cdn.utmify.com.br/scripts/pixel/pixel.js').length - 1, 1);
  assert.equal(h.split('cdn.utmify.com.br/scripts/utms/latest.js').length - 1, 1);
  assert.equal(h.split('app.js?v=').length - 1, 1);
  // Mesmas clientes, mesma ordem, textos novos.
  const names = [...h.matchAll(/<div class="review-by"><strong>([^<]*)<\/strong>/g)].map((m) => m[1]);
  assert.deepEqual(names, ['Mariana S. · São Paulo/SP', 'Carla M. · Belo Horizonte/MG', 'Juliana R. · Curitiba/PR']);
  assert.match(h, /<blockquote>“Modelei todos iguais em minutos/);
});

test('rota da Prensa: serve a página, tira a barra final e falha com segurança se o modelo mudar', async () => {
  const handler = productRoute('modelador-hamburguer');
  const env = { ASSETS: { fetch: async () => new Response(TEMPLATE, { headers: { 'Content-Type': 'text/html' } }) } };
  const ok = await handler({ env, request: new Request('https://x.pages.dev/modelador-hamburguer') });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /Prensa de Hambúrguer/);
  const slash = await handler({ env, request: new Request('https://x.pages.dev/modelador-hamburguer/?utm_source=FB') });
  assert.equal(slash.status, 301);
  assert.equal(slash.headers.get('Location'), 'https://x.pages.dev/modelador-hamburguer?utm_source=FB');
  const broken = await handler({ env: { ASSETS: { fetch: async () => new Response('<html>outra coisa</html>') } }, request: new Request('https://x.pages.dev/modelador-hamburguer') });
  assert.equal(broken.status, 503);
});

test('SEO da Prensa: dados estruturados válidos e fiéis à página', () => {
  const h = renderProductPage(TEMPLATE, getProduct('modelador-hamburguer'));
  const blocks = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1);
  const d = JSON.parse(blocks[0][1]);
  assert.equal(d['@type'], 'Product');
  assert.equal(d.name, 'Prensa de Hambúrguer com Pote — Modele, Empilhe e Congele sem Bagunça');
  assert.deepEqual(d.image, ['https://donaflorautilidades.pages.dev/modelador-hamburguer.webp']);
  assert.equal(d.offers.lowPrice, '34.90'); assert.equal(d.offers.highPrice, '69.90'); assert.equal(d.offers.priceCurrency, 'BRL');
  assert.equal(d.offers.offerCount, 3);
  assert.equal(d.offers.shippingDetails.shippingRate.value, '0.00');
  assert.equal(d.offers.hasMerchantReturnPolicy.merchantReturnDays, 7);
  assert.equal('aggregateRating' in d || 'review' in d, false, 'sem nota inventada');
  assert.match(h, /<meta property="og:image:width" content="1000"><meta property="og:image:height" content="1000">/);
  assert.equal(h.split('og:image" content=').length - 1, 1, 'og:image uma vez só');
});

// ---------------- Descascador de Alho ----------------
test('Descascador: preço do servidor, produto certo no pedido, no gateway e na UTMify', async () => {
  const { env, g, sent } = withUtmify();
  for (const [kit, cents] of [[1, 990], [2, 1790], [3, 2490]]) {
    const r = await (await post(env, body({ product: 'descascador-alho', kit, amount: 99999 }))).json();
    assert.equal(r.payment.amount, cents);
    const tx = JSON.parse(g.calls.filter((c) => c.init.method === 'POST' && new URL(c.url).pathname === '/api/user/transactions').at(-1).init.body);
    assert.equal(tx.amount, cents);
    assert.equal(tx.items[0].externalRef, 'descascador-alho-kit-' + kit);
    assert.equal(tx.items[0].title, `Descascador de Alho Prático — Kit com ${kit} unidade${kit > 1 ? 's' : ''}`);
    const o = env.DB.db.prepare('SELECT product_id, product_name, quantity, amount FROM checkout_orders WHERE id = ?').get(r.orderId);
    assert.deepEqual({ ...o }, { product_id: 'descascador-alho', product_name: 'Descascador de Alho Prático', quantity: kit, amount: cents });
  }
  assert.deepEqual(sent.map((s) => [s.body.products[0].id, s.body.products[0].priceInCents]), [['descascador-alho-kit-1', 990], ['descascador-alho-kit-2', 1790], ['descascador-alho-kit-3', 2490]]);
});

test('Descascador: cartão só à vista (sem parcelas)', async () => {
  const { env } = setup();
  assert.equal((await post(env, body({ product: 'descascador-alho', kit: 3, method: 'CREDIT_CARD', card: { token: 'card_x', installments: 2 } }))).status, 422);
  const c = await (await config({ env, request: new Request(ORIGIN + '/api/payments/config?product=descascador-alho') })).json();
  assert.deepEqual(Object.values(c.kits).map((k) => k.maxInstallments), [1, 1, 1]);
});

test('página do Descascador: conteúdo, preços, avaliações ocultas e nada de outro produto', () => {
  const h = renderProductPage(TEMPLATE, getProduct('descascador-alho'));
  assert.match(h, /<h1 id="product-name">Descascador de Alho Prático — Corte e Descasque sem Cheiro nas Mãos<\/h1><p>Chega de perder tempo descascando alho!/);
  for (const p of ['<strong>1 Descascador</strong><small>Pra facilitar sua rotina</small>', '<strong>R$ 9,90</strong>', '<strong>2 Descascadores</strong><span class="tag">LEVE MAIS, PAGUE MENOS</span><small>Leve o segundo por apenas R$ 8,00</small>', '<strong>R$ 17,90</strong><small>R$ 8,95 cada</small><small class="saving">Economize R$ 1,90</small>', '<strong>3 Descascadores</strong><span class="tag">MÁXIMA ECONOMIA</span><small>Leve o terceiro por apenas R$ 7,00!</small>', '<strong>R$ 24,90</strong><small>Apenas R$ 8,30 cada</small><small class="saving">Economize R$ 4,80</small>']) assert.ok(h.includes(p), p);
  assert.match(h, /value="2" checked/);
  assert.equal(h.includes('<section class="reviews" hidden'), false);
  const quotes = [...h.matchAll(/<blockquote>([^<]*)<\/blockquote>/g)].map((m) => m[1]);
  assert.deepEqual(quotes, ['“Descasco alho em segundos e a mão não fica com cheiro. Virou meu queridinho da cozinha.”', '“Corta a pontinha e já descasca, sem faca, sem bagunça. Prático demais.”', '“Comprei achando que era besteira, hoje não cozinho sem. Até cebolinha ele apara.”']);
  const names = [...h.matchAll(/<div class="review-by"><strong>([^<]*)<\/strong>/g)].map((m) => m[1]);
  assert.deepEqual(names, ['Mariana S. · São Paulo/SP', 'Carla M. · Belo Horizonte/MG', 'Juliana R. · Curitiba/PR']);
  assert.equal(/Mini Mop|mini-mop\.webp|Prensa|modelador-hamburguer/.test(h), false);
  assert.match(h, /<link rel="canonical" href="https:\/\/donaflorautilidades\.pages\.dev\/descascador-alho">/);
  assert.match(h, /og:image" content="https:\/\/donaflorautilidades\.pages\.dev\/descascador-alho\.webp"/);
  const d = JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(d.offers.lowPrice, '9.90'); assert.equal(d.offers.highPrice, '24.90');
});

test('páginas existentes não mudaram com o terceiro produto', () => {
  const h = renderProductPage(TEMPLATE, getProduct('modelador-hamburguer'));
  assert.equal((h.match(/<blockquote>“[^<]+”<\/blockquote>/g) || []).length, 3);
  assert.equal(/Descascador|descascador-alho/.test(h), false);
  assert.equal(/Descascador|descascador-alho/.test(TEMPLATE), false);
});

// ---------------- Forma de Silicone ----------------
test('Forma de Silicone: mesmo preço do Descascador, mas produto independente em tudo', async () => {
  const { env, g, sent } = withUtmify();
  for (const [kit, cents] of [[1, 990], [2, 1790], [3, 2490]]) {
    const r = await (await post(env, body({ product: 'forma-silicone', kit, amount: 1 }))).json();
    assert.equal(r.payment.amount, cents);
    const tx = JSON.parse(g.calls.filter((c) => c.init.method === 'POST' && new URL(c.url).pathname === '/api/user/transactions').at(-1).init.body);
    assert.equal(tx.amount, cents);
    assert.equal(tx.items[0].externalRef, 'forma-silicone-kit-' + kit);
    assert.equal(tx.items[0].title, `Forma de Silicone para Congelar Porções — Kit com ${kit} unidade${kit > 1 ? 's' : ''}`);
    const o = env.DB.db.prepare('SELECT product_id, product_name, quantity, amount FROM checkout_orders WHERE id = ?').get(r.orderId);
    assert.deepEqual({ ...o }, { product_id: 'forma-silicone', product_name: 'Forma de Silicone para Congelar Porções', quantity: kit, amount: cents });
  }
  const d = await (await post(env, body({ product: 'descascador-alho', kit: 3 }))).json();
  assert.equal(env.DB.db.prepare('SELECT product_id FROM checkout_orders WHERE id = ?').get(d.orderId).product_id, 'descascador-alho');
  assert.deepEqual(sent.map((s) => s.body.products[0].id), ['forma-silicone-kit-1', 'forma-silicone-kit-2', 'forma-silicone-kit-3', 'descascador-alho-kit-3']);
});

test('página da Forma de Silicone: conteúdo, cards, avaliações, SEO e nada de outro produto', () => {
  const h = renderProductPage(TEMPLATE, getProduct('forma-silicone'));
  assert.match(h, /<h1 id="product-name">Forma de Silicone para Congelar Porções — Prepare, Congele e Use Quando Quiser<\/h1><p>Organize suas refeições com muito mais praticidade!/);
  for (const p of ['<strong>1 Forma de Silicone</strong><small>Pra facilitar sua rotina</small>', '<strong>R$ 9,90</strong><small>R$ 9,90 cada</small>',
    '<strong>2 Formas de Silicone</strong><span class="tag">DOBRE A PRATICIDADE</span><small>Uma pra carnes, outra pra molhos</small>', '<strong>R$ 17,90</strong><small>R$ 8,95 cada</small><small class="saving">Economize R$ 1,90</small>',
    '<strong>3 Formas de Silicone</strong><span class="tag">MELHOR CUSTO-BENEFÍCIO</span><small>Carnes, molhos e temperos sempre à mão</small>', '<strong>R$ 24,90</strong><small>R$ 8,30 cada</small><small class="saving">Economize R$ 4,80</small>']) assert.ok(h.includes(p), p);
  assert.match(h, /value="2" checked/);
  const quotes = [...h.matchAll(/<blockquote>([^<]*)<\/blockquote>/g)].map((m) => m[1]);
  assert.deepEqual(quotes, ['“Congelo carne moída em porção e tiro só o que vou usar. Acabou descongelar o pacote inteiro.”', '“Molho, caldo, feijão — tudo em porção certinha, empilha no freezer e não ocupa espaço.”', '“Desenforma fácil, vai direto pra frigideira. Meal prep da semana resolvido em minutos.”']);
  const names = [...h.matchAll(/<div class="review-by"><strong>([^<]*)<\/strong>/g)].map((m) => m[1]);
  assert.deepEqual(names, ['Mariana S. · São Paulo/SP', 'Carla M. · Belo Horizonte/MG', 'Juliana R. · Curitiba/PR']);
  assert.equal(/Mini Mop|Prensa|Descascador|mini-mop\.webp|modelador-hamburguer|descascador-alho/.test(h), false);
  assert.match(h, /<link rel="canonical" href="https:\/\/donaflorautilidades\.pages\.dev\/forma-silicone">/);
  assert.match(h, /og:image" content="https:\/\/donaflorautilidades\.pages\.dev\/forma-silicone\.webp"/);
  assert.match(h, /og:title" content="Forma de Silicone para Congelar Porções — Prepare, Congele e Use Quando Quiser"/);
  const d = JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(d.offers.lowPrice, '9.90'); assert.equal(d.offers.highPrice, '24.90'); assert.equal(d.sku, 'forma-silicone');
});

// ---------------- Cortador de Temperos ----------------
test('Cortador: preço do servidor, produto certo no gateway, no banco e na UTMify (pendente e pago no mesmo pedido)', async () => {
  const { env, g, sent } = withUtmify();
  const ids = [];
  for (const [kit, cents] of [[1, 1990], [2, 2790], [3, 3490]]) {
    const r = await (await post(env, body({ product: 'cortador-temperos', kit, amount: 1 }))).json();
    ids.push(r);
    assert.equal(r.payment.amount, cents);
    const tx = JSON.parse(g.calls.filter((c) => c.init.method === 'POST' && new URL(c.url).pathname === '/api/user/transactions').at(-1).init.body);
    assert.equal(tx.amount, cents);
    assert.equal(tx.items[0].externalRef, 'cortador-temperos-kit-' + kit);
    assert.equal(tx.items[0].title, `Cortador de Temperos e Legumes 6 Lâminas — Kit com ${kit} unidade${kit > 1 ? 's' : ''}`);
    const o = env.DB.db.prepare('SELECT product_id, product_name, quantity, amount FROM checkout_orders WHERE id = ?').get(r.orderId);
    assert.deepEqual({ ...o }, { product_id: 'cortador-temperos', product_name: 'Cortador de Temperos e Legumes 6 Lâminas', quantity: kit, amount: cents });
  }
  // Pago: mesmo orderId do pendente, enviado uma vez só, mesmo com consultas repetidas.
  const last = ids.at(-1);
  const p = paymentRow(env, last.orderId);
  pay(g, p.provider_id);
  await hook(env, p.id, { objectId: p.provider_id, data: { id: p.provider_id, status: 'PAID' } });
  await hook(env, p.id, { objectId: p.provider_id, data: { id: p.provider_id, status: 'PAID' } });
  env.DB.db.prepare('UPDATE checkout_payments SET last_checked_at = NULL').run();
  await status(env, last.orderId, last.accessToken);
  const forOrder = sent.filter((s) => s.body.orderId === last.orderId).map((s) => s.body.status);
  assert.deepEqual(forOrder, ['waiting_payment', 'paid']);
  assert.equal(sent.at(-1).body.products[0].id, 'cortador-temperos-kit-3');
  assert.equal(sent.at(-1).body.products[0].priceInCents, 3490);
});

test('página do Cortador: conteúdo, cards, avaliações, SEO e nada de outro produto', () => {
  const h = renderProductPage(TEMPLATE, getProduct('cortador-temperos'));
  assert.match(h, /<h1 id="product-name">Cortador de Temperos e Legumes 6 Lâminas — Corte Tudo em Segundos<\/h1><p>Chega de perder tempo cortando temperos um por um!/);
  for (const p of ['<strong>1 Cortador</strong><small>Pra agilizar o preparo das refeições</small>', '<strong>R$ 19,90</strong><small>R$ 19,90 cada</small>',
    '<strong>2 Cortadores</strong><span class="tag">PRATICIDADE EM DOBRO</span><small>Um pra temperos, outro pra pimentas</small>', '<strong>R$ 27,90</strong><small>R$ 13,95 cada</small><small class="saving">Economize R$ 11,90</small>',
    '<strong>3 Cortadores</strong><span class="tag">LEVE 3 POR MENOS QUE 2 AVULSOS</span><small>Dois pra sua cozinha e um pra presentear</small>', '<strong>R$ 34,90</strong><small>R$ 11,63 cada</small><small class="saving">Economize R$ 24,80</small>']) assert.ok(h.includes(p), p);
  assert.match(h, /value="2" checked/);
  const quotes = [...h.matchAll(/<blockquote>([^<]*)<\/blockquote>/g)].map((m) => m[1]);
  assert.deepEqual(quotes, ['“Cebolinha cortada em segundos, tudo do mesmo tamanho. Acabou ficar picando um por um.”', '“Pressiona e sai tudo em rodelinha — vagem, pimenta, pepino. Prático demais.”', '“Comprei pra testar e virou fixo aqui. Preparo da semana em minutos.”']);
  const names = [...h.matchAll(/<div class="review-by"><strong>([^<]*)<\/strong>/g)].map((m) => m[1]);
  assert.deepEqual(names, ['Mariana S. · São Paulo/SP', 'Carla M. · Belo Horizonte/MG', 'Juliana R. · Curitiba/PR']);
  assert.equal(/Mini Mop|Prensa|Descascador|Forma de Silicone|mini-mop\.webp|modelador-hamburguer|descascador-alho|forma-silicone/.test(h), false);
  assert.match(h, /<link rel="canonical" href="https:\/\/donaflorautilidades\.pages\.dev\/cortador-temperos">/);
  assert.match(h, /og:image" content="https:\/\/donaflorautilidades\.pages\.dev\/cortador-temperos\.webp"/);
  const d = JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(d.offers.lowPrice, '19.90'); assert.equal(d.offers.highPrice, '34.90'); assert.equal(d.sku, 'cortador-temperos');
});
