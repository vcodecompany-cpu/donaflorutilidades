# Dona Flora Utilidades

Páginas de venda direta com checkout próprio (HyperCash), rastreamento UTMify/Pixel e pedidos no D1.
HTML, CSS e JavaScript sem build; backend em Cloudflare Pages Functions.

## Cloudflare Pages
Conectar o repositório, branch main, framework None, sem comando de build, diretório de saída raiz (`.`).

## Produtos
| Produto | Endereço | 1 un. | 2 un. | 3 un. |
|---|---|---|---|---|
| Mini Mop Dobrável | `/` | R$ 29,90 | R$ 47,00 | R$ 59,90 |
| Prensa de Hambúrguer com Pote | `/modelador-hamburguer` | R$ 34,90 | R$ 54,90 | R$ 69,90 |
| Descascador de Alho Prático | `/descascador-alho` | R$ 9,90 | R$ 17,90 | R$ 24,90 |
| Forma de Silicone para Congelar Porções | `/forma-silicone` | R$ 9,90 | R$ 17,90 | R$ 24,90 |
| Cortador de Temperos e Legumes 6 Lâminas | `/cortador-temperos` | R$ 19,90 | R$ 27,90 | R$ 34,90 |

- Preços, textos, ofertas e avaliações: `functions/_lib/products.js` (o servidor sempre cobra por esta tabela).
- A página principal é o `index.html` (Mini Mop). As outras páginas são geradas no servidor a partir dele
  (`functions/_lib/page.js`), então visual, checkout, scripts de rastreamento e rodapé são os mesmos.

### Lançar um produto novo
1. Envie a foto (`.webp`) para a raiz do repositório.
2. Adicione o produto em `functions/_lib/products.js` (copie a entrada da Prensa e troque os dados).
   Sem avaliações autorizadas, use `reviews: null`: a seção fica oculta.
3. Crie `functions/<endereço>/index.js` com:
   ```js
   import { productRoute } from '../_lib/page.js';
   export const onRequestGet = productRoute('<id-do-produto>');
   ```
4. Rode os testes (`node --test tests/checkout.test.mjs` e `python3 tests/browser_products_test.py`).

Checkout, HyperCash, UTMify, Pixel e banco não precisam de mudança.

## Pagamentos e rastreamento
Ver `HYPERCASH-SETUP.md`.
