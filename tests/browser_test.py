"""Teste de ponta a ponta da página (navegador real, API e SDK simulados).
Rodar: python3 tests/browser_test.py  (precisa de playwright + chrome)"""
import json, pathlib, re, sys, threading, http.server, functools
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'tests' / 'screens'; OUT.mkdir(exist_ok=True)
QR = '00020101021226870014br.gov.bcb.pix2565qrcode.exemplo.com.br/pix/v2/abc5204000053039865406059.905802BR6304ABCD'

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8799), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:8799/'

FAKE_SDK = """window.FastSoft={_pk:null,calls:[],
setPublicKey:async k=>{FastSoft._pk=k;FastSoft.calls.push('setPublicKey')},
isThreeDSEnabled:async()=>{FastSoft.calls.push('isThreeDSEnabled');return true},
initializeThreeDS:async d=>{FastSoft.calls.push('initializeThreeDS:'+d.amount+':'+d.installments)},
authenticateThreeDS:async d=>{FastSoft.calls.push('authenticateThreeDS');return {type:'success'}},
finalizeThreeDS:async()=>{FastSoft.calls.push('finalizeThreeDS')},
encrypt:async c=>{FastSoft.calls.push('encrypt');return 'card_TOKEN_123'}};"""

results = []
def check(name, cond):
    results.append((name, bool(cond))); print(('OK   ' if cond else 'FAIL ') + name)

def fill_form(p, card=False):
    p.fill('#name', 'Maria Aparecida Silva'); p.fill('#phone', '41999998888'); p.fill('#email', 'maria@example.com')
    p.fill('#cpf', '52998224725'); p.fill('#cep', '83005170')
    p.wait_for_timeout(300)
    if p.is_visible('#address-manual') or not p.is_visible('#address-summary'):
        p.evaluate("document.getElementById('address-manual').hidden=false")
        p.fill('#street', 'Rua Doutor Motta Junior'); p.fill('#district', 'Centro'); p.fill('#city', 'São José dos Pinhais'); p.fill('#state', 'PR')
    p.fill('#number', '1151')

def run(viewport, label):
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        p = b.new_page(viewport=viewport)
        posted = []; status_calls = {'n': 0}
        p.route('https://viacep.com.br/**', lambda r: r.fulfill(json={'logradouro': 'Rua Doutor Motta Junior', 'bairro': 'Centro', 'localidade': 'São José dos Pinhais', 'uf': 'PR'}))
        p.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(body='', content_type='text/css'))
        p.route('https://js.fastsoftbrasil.com/security.js', lambda r: r.fulfill(body=FAKE_SDK, content_type='application/javascript'))
        p.route('**/api/payments/config*', lambda r: r.fulfill(json={'enabled': True, 'publicKey': 'pk_test', 'methods': ['PIX', 'CREDIT_CARD', 'BOLETO'], 'kits': {'1': {'amount': 2990, 'maxInstallments': 1}, '2': {'amount': 4700, 'maxInstallments': 1}, '3': {'amount': 5990, 'maxInstallments': 1}}}))
        def on_checkout(r):
            body = json.loads(r.request.post_data); posted.append(body)
            m = body['method']
            if m == 'PIX': pay = {'method': 'PIX', 'status': 'WAITING_PAYMENT', 'amount': 5990, 'approved': False, 'pix': {'qrcode': QR, 'expiresAt': '2099-01-01T00:00:00Z'}}
            else: pay = {'method': 'CREDIT_CARD', 'status': 'PROCESSING', 'amount': 5990, 'approved': False, 'card': {}}
            r.fulfill(status=201, json={'orderId': 'DFTEST01ABC', 'accessToken': 'a' * 43, 'payment': pay})
        p.route('**/api/checkout', on_checkout)
        def on_status(r):
            status_calls['n'] += 1
            m = posted[-1]['method'] if posted else 'PIX'
            paid = status_calls['n'] >= 2
            r.fulfill(json={'orderId': 'DFTEST01ABC', 'payment': {'method': m, 'status': 'PAID' if paid else 'WAITING_PAYMENT', 'amount': 5990, 'approved': paid, 'pix': {'qrcode': QR, 'expiresAt': '2099-01-01T00:00:00Z'}}})
        p.route('**/api/orders/**', on_status)
        errors = []; p.on('pageerror', lambda e: errors.append(str(e)))

        # ---------- Pix ----------
        p.goto(BASE); fill_form(p)
        p.screenshot(path=str(OUT / f'{label}-1-form.png'), full_page=False)
        p.click('#buy' if viewport['width'] > 720 else '#mobile-buy')
        p.wait_for_selector('#pay-pix:not([hidden])', timeout=5000)
        check(f'{label}: painel Pix aberto', p.is_visible('#pix-copy') and (p.is_visible('#pix-qr') or viewport['width'] < 700))
        check(f'{label}: copia e cola preenchido', p.input_value('#pix-code') == QR)
        check(f'{label}: sem cronômetro, com aviso de validade', 'Pague em até' not in p.inner_text('#pay-panel') and 'O código vale' in p.inner_text('#pix-note'))
        dark = p.evaluate("(()=>{const c=document.getElementById('pix-qr');const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let k=0;for(let i=0;i<d.length;i+=4)if(d[i]<100)k++;return k})()")
        check(f'{label}: QR desenhado no canvas', dark > 1000)
        check(f'{label}: preço enviado é só o kit (servidor calcula)', posted[-1]['kit'] == 3 and 'amount' not in posted[-1])
        p.screenshot(path=str(OUT / f'{label}-2-pix.png'))
        p.wait_for_selector('#pay-done:not([hidden])', timeout=15000)
        check(f'{label}: confirmação automática após pagamento', 'aprovado' in p.inner_text('#pay-title').lower())
        p.screenshot(path=str(OUT / f'{label}-3-aprovado.png'))

        # ---------- Cartão ----------
        p.goto(BASE); p.evaluate('sessionStorage.clear()'); p.goto(BASE); fill_form(p)
        p.check('input[name=payment][value="Cartão de crédito"]', force=True)
        p.wait_for_selector('#card-fields:not([hidden])')
        opts = p.eval_on_selector_all('#cc-installments option', 'e=>e.map(o=>o.textContent)')
        check(f'{label}: cartão só à vista', len(opts) == 1 and 'à vista' in opts[0])
        p.fill('#cc-number', '4000000000002701'); p.fill('#cc-name', 'MARIA A SILVA'); p.fill('#cc-exp', '1230'); p.fill('#cc-cvv', '123')
        p.select_option('#cc-installments', '1')
        p.screenshot(path=str(OUT / f'{label}-4-cartao.png'), full_page=False)
        status_calls['n'] = 0
        p.click('#buy' if viewport['width'] > 720 else '#mobile-buy')
        p.wait_for_selector('#pay-done:not([hidden])', timeout=15000)
        sent = posted[-1]
        raw = json.dumps(sent)
        check(f'{label}: cartão envia só token + parcelas', sent['card'] == {'token': 'card_TOKEN_123', 'installments': 1})
        check(f'{label}: número/CVV do cartão nunca enviados', '4000000000002701' not in raw and '"123"' not in raw and 'cvv' not in raw.lower())
        calls = p.evaluate('FastSoft.calls')
        check(f'{label}: 3DS na ordem certa', calls == ['setPublicKey', 'isThreeDSEnabled', 'initializeThreeDS:5990:1', 'authenticateThreeDS', 'finalizeThreeDS', 'encrypt'])
        check(f'{label}: CVV limpo após envio', p.input_value('#cc-cvv') == '')
        check(f'{label}: sem erros de JavaScript', not errors)
        p.screenshot(path=str(OUT / f'{label}-5-cartao-aprovado.png'))
        b.close()

run({'width': 1280, 'height': 900}, 'desktop')
run({'width': 390, 'height': 844}, 'mobile')
srv.shutdown()
failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} verificações OK')
sys.exit(1 if failed else 0)
