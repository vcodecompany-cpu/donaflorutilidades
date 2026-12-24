// Página de venda de um produto do catálogo, gerada a partir do index.html (página do Mini Mop).
// Assim todas as páginas têm o mesmo visual, checkout, scripts de rastreamento e rodapé;
// só o conteúdo do produto muda. Feito no servidor para o WhatsApp/Facebook verem o nome e a foto certos.
import { getProduct, PRODUCTS, SITE_URL } from './products.js';

const brl = (cents) => 'R$ ' + (cents / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Troca exata; se o modelo mudar e o trecho sumir, falha (melhor erro do que página com produto errado).
function swap(html, from, to, count = 1) {
  const n = html.split(from).length - 1;
  if (n !== count) throw new Error(`Modelo mudou: esperava ${count}x "${from.slice(0, 60)}", achei ${n}x`);
  return html.split(from).join(to);
}
function swapRe(html, re, to, count = 1) {
  const n = (html.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length;
  if (n !== count) throw new Error(`Modelo mudou: esperava ${count}x ${re}, achei ${n}x`);
  return html.replace(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'), to);
}
const byId = (html, id, inner) => swapRe(html, new RegExp(`(<(\\w+)[^>]*\\bid="${id}"[^>]*>)[\\s\\S]*?(</\\2>)`), `$1${inner}$3`);
const meta = (html, attr, key, value) => swapRe(html, new RegExp(`(<meta ${attr}="${key}" content=")[^"]*(")`), `$1${esc(value)}$2`);

export function offersHtml(p) {
  const unitPrice1 = p.offers[1].amount;
  const def = p.defaultOffer || 3;
  return Object.entries(p.offers).map(([q, o], i) => {
    const qty = Number(q);
    const label = qty + ' ' + p.unit[qty === 1 ? 0 : 1];
    const saving = unitPrice1 * qty - o.amount;
    const desc = `<strong>${esc(label)}</strong>${o.tag ? `<span class="tag">${esc(o.tag)}</span>` : ''}<small>${esc(o.text)}</small>${o.extra ? `<small>${esc(o.extra)}</small>` : ''}`;
    const price = `<strong>${brl(o.amount)}</strong><small>${esc(o.eachPrefix || '')}${brl(Math.round(o.amount / qty))} cada</small>${saving > 0 ? `<small class="saving">Economize ${brl(saving)}</small>` : ''}`;
    return `<label class="option"><input type="radio" name="kit" value="${i}" ${qty === def ? 'checked' : ''}><span class="desc">${desc}</span><span class="price">${price}</span></label>`;
  }).join('');
}

// Dados estruturados (schema.org) para o Google entender produto, preço, frete e troca.
// Só fatos que estão na página: preços do catálogo, frete grátis, 4 a 7 dias úteis, devolução em 7 dias.
export function productJsonLd(p) {
  const url = SITE_URL + p.route;
  const amounts = Object.values(p.offers).map((o) => o.amount);
  const reais = (c) => (c / 100).toFixed(2);
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    description: p.description,
    image: [SITE_URL + '/' + p.image],
    sku: p.id,
    productID: p.id,
    brand: { '@type': 'Brand', name: 'Dona Flora Utilidades' },
    offers: {
      '@type': 'AggregateOffer',
      url,
      priceCurrency: 'BRL',
      lowPrice: reais(Math.min(...amounts)),
      highPrice: reais(Math.max(...amounts)),
      offerCount: amounts.length,
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: 'Dona Flora Utilidades' },
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: { '@type': 'MonetaryAmount', value: '0.00', currency: 'BRL' },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'BR' },
        deliveryTime: {
          '@type': 'ShippingDeliveryTime',
          handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
          transitTime: { '@type': 'QuantitativeValue', minValue: 4, maxValue: 7, unitCode: 'DAY' },
        },
      },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'BR',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: 7,
        returnFees: 'https://schema.org/FreeReturn',
      },
    },
  };
}

// Dados que o navegador usa (preços só para mostrar; o valor cobrado vem do servidor).
export function clientProduct(p) {
  return {
    id: p.id, name: p.name, unit: p.unit,
    kits: Object.entries(p.offers).map(([q, o]) => ({ qty: Number(q), price: o.amount })),
  };
}

export function renderProductPage(template, p) {
  let h = template;
  const url = SITE_URL + p.route;
  const def = p.offers[p.defaultOffer || 3];
  const defQty = p.defaultOffer || 3;

  // ---- cabeçalho / SEO / compartilhamento ----
  h = swapRe(h, /<title>[^<]*<\/title>/, `<title>${esc(p.seo.title)}</title>`);
  h = meta(h, 'name', 'description', p.seo.description);
  h = swapRe(h, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`);
  h = meta(h, 'property', 'og:title', p.seo.ogTitle);
  h = meta(h, 'property', 'og:description', p.seo.ogDescription);
  h = meta(h, 'property', 'og:url', url);
  h = meta(h, 'property', 'og:image', SITE_URL + '/' + p.image);
  h = swap(h, '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:card" content="summary_large_image"><meta property="og:image:alt" content="${esc(p.imageAlt)}">` +
    (p.imageSize ? `<meta property="og:image:width" content="${p.imageSize[0]}"><meta property="og:image:height" content="${p.imageSize[1]}">` : '') +
    `<meta property="product:retailer_item_id" content="${esc(p.id)}"><meta property="product:price:amount" content="${(p.offers[1].amount / 100).toFixed(2)}"><meta property="product:price:currency" content="BRL">`);
  h = swap(h, '<link rel="preload" as="image" href="mini-mop.webp">', `<link rel="preload" as="image" href="${esc(p.image)}">`);
  h = swap(h, '</head>', `<script type="application/ld+json">${JSON.stringify(productJsonLd(p)).replace(/</g, '\\u003c')}</script></head>`);
  // Dados do produto para o app.js (antes dele carregar).
  const data = JSON.stringify(clientProduct(p)).replace(/</g, '\\u003c');
  h = swap(h, '<script src="qr.js', `<script>window.DF_PRODUCT=${data};</script><script src="qr.js`);

  // ---- produto ----
  h = swapRe(h, /<img width="76" height="76" decoding="async" src="mini-mop\.webp" alt="[^"]*"/,
    `<img width="76" height="76" decoding="async" src="${esc(p.image)}" alt="${esc(p.imageAlt)}"`);
  h = swapRe(h, /<h1 id="product-name">[^<]*<\/h1><p>[^<]*<\/p>/, `<h1 id="product-name">${esc(p.name)}</h1><p>${esc(p.description)}</p>`);
  h = swapRe(h, /<div id="kits">[\s\S]*?<\/label><\/div><\/section>/, `<div id="kits">${offersHtml(p)}</div></section>`);

  // ---- avaliações: mesmas clientes e ordem, textos deste produto ----
  if (p.reviews && p.reviews.length) {
    let i = 0;
    h = swapRe(h, /<blockquote>[^<]*<\/blockquote>/, () => `<blockquote>“${esc(p.reviews[i++])}”</blockquote>`, p.reviews.length);
  } else {
    // Sem depoimentos autorizados ainda: componente fica pronto, mas oculto e sem textos de outro produto.
    h = swapRe(h, /<blockquote>[^<]*<\/blockquote>/, '<blockquote></blockquote>', 3);
    h = swap(h, '<section class="reviews" ', '<section class="reviews" hidden style="display:none" ');
  }

  // ---- resumo ----
  h = swapRe(h, /<img fetchpriority="high" src="mini-mop\.webp" alt="[^"]*"/, `<img fetchpriority="high" src="${esc(p.image)}" alt="${esc(p.imageAlt)}"`);
  h = byId(h, 'quantity', esc('Kit com ' + defQty + ' ' + p.unit[defQty === 1 ? 0 : 1]));
  h = byId(h, 'subtotal', brl(def.amount));
  h = byId(h, 'total', brl(def.amount));
  h = byId(h, 'mobile-total', brl(def.amount));

  // Nada de outro produto pode sobrar na página (nome, foto ou texto das avaliações).
  for (const other of Object.values(PRODUCTS)) {
    if (other.id === p.id) continue;
    if (h.includes(other.image) || h.includes(other.shortName) || h.includes(other.unit[1])) throw new Error(`Sobrou conteúdo de ${other.id} na página`);
  }
  return h;
}

// Handler de rota: functions/<rota>/index.js exporta este onRequestGet com o id do produto.
export function productRoute(productId) {
  return async function onRequestGet({ request, env }) {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/') && url.pathname !== '/') {
      url.pathname = url.pathname.replace(/\/+$/, '');
      return Response.redirect(url.toString(), 301);
    }
    const product = getProduct(productId);
    try {
      const res = await env.ASSETS.fetch(new URL('/', url));
      if (!res.ok) throw new Error('modelo indisponível: ' + res.status);
      const html = renderProductPage(await res.text(), product);
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate', 'X-Content-Type-Options': 'nosniff' } });
    } catch (err) {
      console.error('product_page_error', productId, err && err.message);
      return new Response('Página temporariamente indisponível. Tente novamente em instantes.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '30' } });
    }
  };
}
