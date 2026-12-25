"""Teste no navegador da página da Prensa (/modelador-hamburguer) e do Mini Mop com vários produtos.
API e SDK simulados: nenhuma cobrança real. Rodar: python3 tests/browser_products_test.py
(precisa de node, playwright e chrome)"""
import json, pathlib, subprocess, threading, http.server, functools, datetime
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'tests' / 'screens'; OUT.mkdir(exist_ok=True)
QR = '00020101021226870014br.gov.bcb.pix2565qrcode.exemplo.com.br/pix/v2/abc5204000053039865406059.905802BR6304ABCD'
PRICES = {'mini-mop': {1: 2990, 2: 4700, 3: 5990}, 'modelador-hamburguer': {1: 3490, 2: 5490, 3: 6990}, 'descascador-alho': {1: 990, 2: 1790, 3: 2490}, 'forma-silicone': {1: 990, 2: 1790, 3: 2490}, 'cortador-temperos': {1: 1990, 2: 2790, 3: 3490}}
UNITS = {'mini-mop': ('Mini Mop', 'Mini Mops'), 'modelador-hamburguer': ('Prensa', 'Prensas'), 'descascador-alho': ('Descascador', 'Descascadores'), 'forma-silicone': ('Forma de Silicone', 'Formas de Silicone'), 'cortador-temperos': ('Cortador', 'Cortadores')}
NAMES = {'modelador-hamburguer': 'Prensa de Hambúrguer com Pote', 'descascador-alho': 'Descascador de Alho Prático', 'forma-silicone': 'Forma de Silicone para Congelar Porções', 'cortador-temperos': 'Cortador de Temperos e Legumes 6 Lâminas'}

# As páginas de produto são geradas pelo mesmo código do servidor (functions/_lib/page.js).
RENDER = """import fs from 'node:fs';
const { renderProductPage } = await import(process.argv[1] + '/functions/_lib/page.js');
const { getProduct } = await import(process.argv[1] + '/functions/_lib/products.js');
process.stdout.write(renderProductPage(fs.readFileSync(process.argv[1] + '/index.html', 'utf8'), getProduct(process.argv[2])));"""
PAGES = {'/' + pid: subprocess.run(['node', '--input-type=module', '-e', RENDER, str(ROOT), pid], capture_output=True, check=True).stdout for pid in NAMES}

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=str(ROOT), **k)
    def log_message(self, *a): pass
    def do_GET(self):
        path = self.path.split('?')[0]
        if path in PAGES:
            self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.end_headers(); self.wfile.write(PAGES[path]); return
        return super().do_GET()
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8798), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:8798'

results = []
def txt(p, sel): return (p.text_content(sel) or '').replace('\xa0', ' ')
def check(name, cond):
    results.append((name, bool(cond))); print(('OK   ' if cond else 'FAIL ') + name)

def fill_form(p):
    p.fill('#name', 'Maria Aparecida Silva'); p.fill('#phone', '41999998888'); p.fill('#email', 'maria@example.com')
    p.fill('#cpf', '52998224725'); p.fill('#cep', '83005170'); p.wait_for_timeout(300)
    p.fill('#number', '1151')

def page_run(pw, path, viewport, label, product):
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    p = b.new_page(viewport=viewport)
    posted, configs, errors = [], [], []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.route('https://viacep.com.br/**', lambda r: r.fulfill(json={'logradouro': 'Rua A', 'bairro': 'Centro', 'localidade': 'Curitiba', 'uf': 'PR'}))
    p.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(body='', content_type='text/css'))
    p.route('https://cdn.utmify.com.br/**', lambda r: r.fulfill(body='', content_type='application/javascript'))
    def on_config(r):
        configs.append(r.request.url)
        pid = r.request.url.split('product=')[-1] if 'product=' in r.request.url else 'mini-mop'
        r.fulfill(json={'enabled': True, 'publicKey': 'pk', 'methods': ['PIX', 'CREDIT_CARD', 'BOLETO'], 'product': pid,
                        'kits': {str(k): {'amount': v, 'maxInstallments': 1} for k, v in PRICES[pid].items()}})
    p.route('**/api/payments/config*', on_config)
    def on_checkout(r):
        body = json.loads(r.request.post_data); posted.append(body)
        amount = PRICES[body.get('product', 'mini-mop')][body['kit']]
        r.fulfill(status=201, json={'orderId': 'DFTEST01ABC', 'accessToken': 'a' * 43, 'payment': {'method': 'PIX', 'status': 'WAITING_PAYMENT', 'amount': amount, 'approved': False, 'pix': {'qrcode': QR, 'expiresAt': (datetime.datetime.utcnow() + datetime.timedelta(minutes=59, seconds=50)).strftime('%Y-%m-%dT%H:%M:%SZ')}}})
    p.route('**/api/checkout', on_checkout)
    p.route('**/api/orders/**', lambda r: r.fulfill(json={'orderId': 'DFTEST01ABC', 'payment': {'method': 'PIX', 'status': 'WAITING_PAYMENT', 'amount': 1, 'approved': False}}))

    p.goto(BASE + path + '?utm_source=FB&utm_campaign=camp-' + product + '&fbclid=XYZ'); p.wait_for_timeout(600)
    p.screenshot(path=str(OUT / f'{product}-{label}.png'), full_page=True)
    expected = PRICES[product]
    if product in NAMES:
        check(f'{label}: título certo', NAMES[product] in p.title())
        check(f'{label}: imagem certa carregou (produto e resumo)', p.evaluate(f"[...document.querySelectorAll('img[src=\"{product}.webp\"]')].filter(i=>i.complete&&i.naturalWidth>0).length") == 2)
        others = [n for k, n in NAMES.items() if k != product] + ['Mini Mop']
        body_text = p.inner_text('body')
        check(f'{label}: nada de outro produto na tela', not any(o in body_text for o in others))
    if product == 'cortador-temperos':
        check(f'{label}: avaliações do Cortador na ordem certa', 'Cebolinha cortada em segundos' in p.inner_text('section.reviews'))
    if product == 'forma-silicone':
        check(f'{label}: avaliações da Forma na ordem certa', 'Congelo carne moída em porção' in p.inner_text('section.reviews'))
    if product == 'descascador-alho':
        check(f'{label}: avaliações visíveis com os textos do Descascador', p.is_visible('section.reviews') and 'Descasco alho em segundos' in p.inner_text('section.reviews'))
    check(f'{label}: kit de 3 selecionado e resumo certo', txt(p, '#total') == f'R$ {expected[3]/100:.2f}'.replace('.', ','))
    for i, q in enumerate([1, 2, 3]):
        p.click(f'#kits label:nth-child({i+1})'); p.wait_for_timeout(50)
        unit = UNITS[product][0 if q == 1 else 1]
        ok = txt(p, '#total') == f'R$ {expected[q]/100:.2f}'.replace('.', ',') and txt(p, '#quantity') == f'Kit com {q} {unit}' and txt(p, '#mobile-total') == txt(p, '#total')
        check(f'{label}: kit {q} atualiza o resumo', ok)
    fill_form(p); p.click('#mobile-buy' if viewport['width'] < 700 else '#buy'); p.wait_for_timeout(800)
    sent = posted[-1] if posted else {}
    check(f'{label}: checkout envia o produto certo', sent.get('product') == product and sent.get('kit') == 3 and 'amount' not in sent)
    check(f'{label}: UTMs e fbclid vão junto', (sent.get('tracking') or {}).get('utm_campaign') == 'camp-' + product and sent['tracking'].get('fbclid') == 'XYZ')
    check(f'{label}: config pedida para o produto certo', configs and configs[-1].endswith('product=' + product))
    mobile = viewport['width'] < 700
    check(f'{label}: painel do Pix com valor, código e botões', p.is_visible('#pix-copy') and p.is_visible('#pix-paid') and p.is_visible('#pix-back') and txt(p, '#pix-amount') == f'R$ {expected[3]/100:.2f}'.replace('.', ',') and p.input_value('#pix-code') == QR)
    check(f'{label}: título e aviso de confiança', txt(p, '#pay-title') == 'Falta só pagar o Pix 💚' and 'É a gente mesmo, pode pagar tranquila. O código vale por 1 hora.' in txt(p, '#pix-note'))
    check(f'{label}: sem cronômetro na tela', 'Pague em até' not in p.inner_text('#pay-panel'))
    check(f'{label}: QR Code só no computador', p.is_visible('#pix-qr') != mobile)
    p.click('#pix-paid'); p.wait_for_timeout(600)
    check(f'{label}: "Já paguei" confere e avisa que ainda não caiu', 'Ainda não recebemos a confirmação' in txt(p, '#pix-status'))
    check(f'{label}: sem erros de JavaScript', not errors)
    if not viewport['width'] < 700:
        p.reload(); p.wait_for_timeout(400)
        check(f'{label}: pedido em aberto continua na mesma página ao recarregar', p.is_visible('#pay-panel'))
    b.close()

with sync_playwright() as pw:
    for vp, label in [({'width': 1366, 'height': 900}, 'desktop'), ({'width': 390, 'height': 844}, 'mobile')]:
        page_run(pw, '/cortador-temperos', vp, label + ' cortador', 'cortador-temperos')
        page_run(pw, '/forma-silicone', vp, label + ' forma', 'forma-silicone')
        page_run(pw, '/descascador-alho', vp, label + ' descascador', 'descascador-alho')
        page_run(pw, '/modelador-hamburguer', vp, label + ' prensa', 'modelador-hamburguer')
        page_run(pw, '/', vp, label + ' mini mop', 'mini-mop')

ok = sum(1 for _, c in results if c)
print(f'\n{ok}/{len(results)} verificações OK')
raise SystemExit(0 if ok == len(results) else 1)
