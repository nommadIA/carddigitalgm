# CardDigital GM — implantação da correção Mercado Pago

## Ordem obrigatória

1. Faça backup do projeto e do banco.
2. No Supabase SQL Editor, execute primeiro `supabase_mercadopago_setup.sql` caso a tabela `public.mp_orders` ainda não exista.
3. Execute `supabase_mercadopago_activation_rpc.sql`. A função RPC faz a ativação em uma transação e registra cada ID de pagamento uma única vez.
4. No Netlify, confirme as variáveis de servidor:
   - `MERCADOPAGO_ACCESS_TOKEN` (Access Token de teste no ambiente de teste; produção somente quando aprovada).
   - `MERCADOPAGO_WEBHOOK_SECRET` (segredo do mesmo ambiente do Access Token).
   - `SUPABASE_SERVICE_ROLE_KEY` (somente em variáveis de ambiente do servidor).
   - `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (ou as equivalentes `SUPABASE_URL` e `SUPABASE_ANON_KEY`).
   - `APP_URL=https://carddigitalgmapp.netlify.app`.
5. No Mercado Pago Developers, mantenha o webhook de teste em:
   `https://carddigitalgmapp.netlify.app/api/mercadopago/webhook`
6. Em eventos, habilite **Planos e assinaturas** e **Pagamentos**. O primeiro inclui `subscription_preapproval` e `subscription_authorized_payment`; Pagamentos envia `payment`.
7. Publique a branch `correcao-mercadopago` em um deploy de preview/branch do Netlify. Não faça merge na `main` até passar nos testes.

## O que mudou

- O pedido precisa ser persistido na tabela dedicada `mp_orders`; falha de banco não é tratada como sucesso.
- Webhooks exigem assinatura HMAC válida e `x-request-id`.
- Erros transitórios ao consultar/sincronizar recursos do Mercado Pago retornam erro HTTP para permitir nova tentativa.
- Cobranças recorrentes são consultadas em `/authorized_payments/{id}`, e o pagamento associado é validado na API Payments.
- A ativação e renovação são feitas pela RPC `mp_activate_paid_order`, com bloqueio do pedido e chave única por ID de pagamento.
- O mesmo webhook/pagamento repetido não ativa nem renova novamente.
- O arquivo local `.env` foi removido desta branch e incluído no `.gitignore`. Como já esteve versionado, rotacione as chaves que estavam nele e remova-as também do histórico do Git, se continham segredos reais.

## Testes antes de produção

- GET `/api/mercadopago/status`: deve retornar `configured: true`, `mode: sandbox` e `webhookSecretConfigured: true`.
- Criar checkout de teste e confirmar que o pedido aparece em `public.mp_orders`.
- Fazer um pagamento de teste aprovado e confirmar uma única linha em `mp_processed_payments`, a assinatura em `public.subscriptions` e o usuário no painel administrativo.
- Reenviar o mesmo webhook: a data de expiração não pode avançar novamente.
- Fazer uma nova cobrança recorrente aprovada: a expiração deve avançar uma vez.
- Enviar webhook com assinatura inválida: deve receber HTTP 401.
- Simular indisponibilidade temporária da API/Supabase: o endpoint deve retornar erro e permitir retry.

## Importante

A presença do código e a compilação não substituem um pagamento de teste real. Não considere a integração pronta para produção até concluir os testes acima. Nunca coloque Access Token, Webhook Secret ou Service Role Key em variáveis `VITE_*`, no frontend ou em mensagens.
