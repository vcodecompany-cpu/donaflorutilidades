# Checkout próprio — HyperCash (Pix, cartão e boleto)

Branch de desenvolvimento: `checkout-hypercash`. A `main` (produção) não foi alterada.

## Como funciona
- **Preço:** calculado só no servidor (`functions/_lib/checkout.js`, `KITS`). O navegador envia apenas o kit escolhido.
- **Pix:** o servidor cria a transação, a página mostra o QR Code (gerado no próprio navegador por `qr.js`, sem serviço externo), o copia e cola, a contagem regressiva e consulta o status a cada 5 s.
- **Cartão:** os dados são digitados na página e criptografados no navegador pelo SDK oficial (`https://js.fastsoftbrasil.com/security.js`), com 3DS quando a conta tiver. O servidor recebe só o token (`card.hash`). Número, CVV e validade nunca chegam ao servidor nem a logs.
- **Boleto:** tenta gerar na HyperCash. Se a conta não estiver habilitada, a página avisa que está indisponível e nada é cobrado.
- **Banco D1:** tabelas `checkout_orders`, `checkout_payments` e `checkout_webhook_events`, criadas automaticamente no primeiro uso (o mesmo SQL está em `migrations/0002_checkout.sql`).
- **Cobrança duplicada:** chave única por tentativa, índice que impede dois pagamentos abertos no mesmo pedido, e nenhuma repetição automática depois de erro de rede.
- **Webhook:** `POST /api/webhooks/hypercash`. A documentação da HyperCash não publica assinatura, então cada cobrança leva uma URL assinada, e o pagamento só é atualizado depois de consultar a transação direto na API e conferir valor, transação e pedido.
- **Proteções:** limite de 8 pedidos por IP a cada 15 min e de 4 tentativas de cartão por CPF por hora, para dificultar teste de cartões roubados. O status do pedido só é visto com um token secreto e não mostra dados pessoais.

## Variáveis no Cloudflare Pages
| Nome | Onde | Observação |
|---|---|---|
| `HYPERCASH_SECRET_KEY` | Secret | já configurada |
| `HYPERCASH_PUBLIC_KEY` | Variável | já configurada |
| `DB` | Binding D1 (`donaflora-db`) | já configurado |
| `PAYMENTS_ENABLED` | Variável | **`true` só no ambiente Preview** para testar. Sem ela, nada é cobrado. |
| `PAYMENT_METHODS` | Variável (opcional) | padrão `PIX,CREDIT_CARD,BOLETO`; use `PIX,CREDIT_CARD` para esconder o boleto |

Para conferir os bindings sem expor valores: abra `/api/payments/status` no endereço do Preview.

## Testar no Preview
A HyperCash só documenta ambiente de produção. **Todo teste no Preview usa a conta real.**
1. Pix: faça um pedido de 1 kit (R$ 29,90). Gerar o QR Code não cobra nada. Pague com seu próprio Pix e confira se a página mostra "Pagamento aprovado" sozinha em até alguns segundos.
2. Cartão: use um cartão seu, 1 kit, à vista. Confirme a aprovação na página e no painel da HyperCash. Depois, estorne pelo painel.
3. Recusa: digite uma validade antiga ou CVV errado para ver a mensagem de recusa.
4. Os cartões de teste da documentação de 3DS (ex.: Visa `4000000000002701`) só funcionam se a sua conta tiver modo de teste. Confirme com a HyperCash antes.

## Testes automatizados
- `node --test tests/checkout.test.mjs` — backend com banco e gateway simulados (20 testes).
- `python3 tests/browser_test.py` — página em navegador real, desktop e celular (24 verificações).

## Antes de publicar na main
- Confirmar com a HyperCash: formato exato da resposta de criação, se existe assinatura de webhook, campos do boleto e se há modo de teste.
- Fazer pelo menos um Pix e um cartão reais aprovados no Preview.
- Só então definir `PAYMENTS_ENABLED=true` em Production e fazer o merge na `main`.

## UTMify (vendas pagas)

- Pix/boleto gerado é enviado uma vez como `waiting_payment`; quando pago, é enviado uma vez como `paid` (`POST https://api.utmify.com.br/api-credentials/orders`). Cartão só é enviado quando pago.
- A integração da UTMify dentro da HyperCash deve ficar **desligada**, senão as vendas duplicam.
- A UTMify repassa a compra para o Pixel da Meta configurado na conta dela (configurado para disparar Purchase só em venda aprovada).
- As UTMs (`utm_*`, `src`, `sck`) do link do anúncio são guardadas no pedido.
- Variável no Cloudflare (Produção, tipo **Secret**): `UTMIFY_API_TOKEN`. Sem ela, nada é enviado e o checkout funciona normalmente.
- Se o envio falhar, o pedido fica com `utmify_state = FAILED` e é reenviado na próxima consulta de status ou no próximo webhook.
- Banco: colunas novas em `migrations/0003_utmify.sql` (já aplicadas no donaflora-db).
