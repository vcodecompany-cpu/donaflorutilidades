# Integração HyperCash — etapa inicial
Branch de desenvolvimento; pagamentos desabilitados. Não publicar como checkout funcional.
## Cloudflare (Preview)
- HYPERCASH_SECRET_KEY: segredo, nunca no GitHub.
- HYPERCASH_PUBLIC_KEY: chave pública do SDK.
- DB: binding D1; aplicar migrations/0001_orders.sql em banco de testes.
## Documentação
https://docs.hypercash.com.br/docs/intro/authentication
https://docs.hypercash.com.br/docs/api/user-transaction-controller-create-transaction
Basic Auth: usuário literal x, senha chave secreta.
## Pendências
Confirmar esquema de resposta Pix, status, idempotência do gateway, webhook e ambiente de testes. Implementar endpoints de criação e consulta, autenticação do webhook ou reconciliação autenticada, armazenamento protegido de dados de entrega, interface Pix e cartão com SDK oficial. Não registrar PAN, CVV ou tokens em logs. Validar preço no servidor. Não repetir POST após timeout sem reconciliação. Manter pagamento desabilitado até testes e revisão PCI DSS. Nenhuma cobrança é criada nesta etapa.
