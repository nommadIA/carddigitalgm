# CardDigital GM — implantação da correção Mercado Pago

## Estado desta branch

Esta correção foi portada para uma branch criada a partir da versão atual da `main`. A branch `main` permanece sem alterações feitas por esta auditoria.

## Ordem obrigatória

1. Faça backup do banco e confirme que o tenant master `6f4ee596-eb5e-415f-9189-d571ad85ed95` existe.
2. Confirme que `public.app_settings` possui uma linha para esse tenant master.
3. Confirme que `public.subscriptions` existe e contém as colunas `tenant_id`, `user_id`, `user_email`, `user_name`, `phone`, `plan_id`, `status`, `gateway`, `starts_at`, `expires_at`, `requested_plan_id`, `requested_at`, `notes` e `updated_at`. Se necessário, execute `supabase_plans_setup.sql` antes da RPC. Atenção: esse script legado contém policies amplas para `anon` e `authenticated`; não o execute em produção sem revisar as permissões.
4. No Supabase SQL Editor, execute `supabase_mercadopago_setup.sql` caso `public.mp_orders` ainda não exista.
5. Execute `supabase_mercadopago_activation_rpc.sql`. O script cria a tabela de idempotência, verifica e cria o índice único por e-mail e instala a RPC transacional. Se houver e-mails duplicados em `subscriptions`, o script interrompe com erro explicativo; saneie os registros antes de tentar novamente.
6. Depois de aplicar os scripts legados e testar em um banco de homologação, revise e execute `supabase_security_hardening.sql` para substituir as policies abertas por isolamento por tenant. Faça backup antes: esta migração restringe escrita direta em `subscriptions` e notificações e pode revelar fluxos do frontend que dependiam das permissões antigas.
7. No Netlify, confirme as variáveis de servidor:
   - `MERCADOPAGO_ACCESS_TOKEN` (Access Token de teste no ambiente de teste; produção somente após aprovação).
   - `MERCADOPAGO_WEBHOOK_SECRET` (segredo do mesmo ambiente do Access Token).
   - `SUPABASE_SERVICE_ROLE_KEY` (somente em variável de ambiente do servidor; nunca em `VITE_*`).
   - `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (chaves públicas do cliente).
   - `APP_URL=https://carddigitalgmapp.netlify.app`.
8. No Mercado Pago Developers, mantenha o webhook de teste em:
   `https://carddigitalgmapp.netlify.app/api/mercadopago/webhook`
9. Habilite **Planos e assinaturas** e **Pagamentos**. O primeiro inclui `subscription_preapproval` e `subscription_authorized_payment`; Pagamentos envia `payment`.
10. Publique esta branch em um deploy de preview/branch do Netlify. Não faça merge na `main` até passar nos testes.

## O que mudou

- Pedido só é considerado persistido quando `mp_orders` confirma a gravação.
- Ativação usa exclusivamente Service Role no servidor e a RPC `mp_activate_paid_order`; falhas de banco não são convertidas em sucesso.
- A RPC bloqueia o pedido, impede reutilização do mesmo ID de pagamento em outro pedido e impede que o mesmo pagamento renove duas vezes.
- Cobranças recorrentes consultam `subscription_authorized_payment` e validam a cobrança associada na API de pagamentos.
- Webhooks exigem HMAC válido, segredo configurado e `x-request-id`.
- Erros transitórios de consulta/sincronização retornam HTTP de erro para permitir nova tentativa.
- Notificações usam os campos `tenant_id` e `user_email`, compatíveis com o schema SQL.
- O registro master em `app_settings` é obrigatório para concluir a transação; se não existir, a RPC falha e não confirma a ativação.
- O arquivo `.env` foi removido desta branch e os arquivos de ambiente locais foram adicionados ao `.gitignore`. Isso não remove o arquivo dos commits antigos nem corrige a `main`; veja o aviso de segurança abaixo.

## Testes antes de produção

- GET `/api/mercadopago/status`: `configured: true`, `mode: sandbox` e `webhookSecretConfigured: true`.
- Criar checkout de teste e confirmar o pedido em `public.mp_orders`.
- Fazer pagamento de teste aprovado e confirmar a linha em `mp_processed_payments`, a assinatura em `public.subscriptions` e o usuário no painel administrativo.
- Reenviar o mesmo webhook: a expiração não pode avançar novamente.
- Simular uma nova cobrança recorrente aprovada: a expiração deve avançar uma única vez.
- Webhook com assinatura inválida: HTTP 401.
- Indisponibilidade temporária do Mercado Pago/Supabase: endpoint deve retornar erro e permitir retry.

## Avisos de segurança importantes

- O repositório público continha um arquivo `.env` versionado com uma chave `VITE_GEMINI_API_KEY`. Considere essa chave exposta: revogue/rotacione-a no Google AI Studio/Google Cloud e atualize apenas a variável de ambiente necessária. Remover o arquivo nesta branch não apaga seu conteúdo do histórico Git nem da `main`; mantenha o repositório privado até remover o histórico sensível ou concluir a rotação.
- `VITE_SUPABASE_ANON_KEY`, Firebase Web API Key e VAPID public key são valores de cliente e não equivalem à Service Role/segredo privado. A segurança do Supabase depende de RLS correto.
- Os scripts SQL legados `supabase_schema.sql` e `supabase_plans_setup.sql` ainda contêm policies permissivas. A migração `supabase_security_hardening.sql` substitui as policies de tabelas principais, mas deve ser validada em homologação antes de produção; não execute somente parte da migração.
- `db_setup.sql` contém um PIN/senha padrão previsível no seed de `app_security`. Não use esse valor em produção; substitua/remova o seed padrão e altere as credenciais existentes.
- Nunca coloque Access Token, Webhook Secret, Service Role Key ou VAPID private key em variáveis `VITE_*`, no frontend ou em mensagens.

## Limites desta entrega

A branch contém correções de código e SQL, mas o SQL não foi executado no banco, o Netlify não foi publicado e nenhum pagamento real de teste foi processado. A compilação ainda precisa ser validada em ambiente de build.


## Verificação automatizada

Foi adicionado `.github/workflows/ci.yml` para executar instalação, build de produção e TypeScript. O primeiro teste detectou divergência entre `package.json` e `package-lock.json`; o workflow foi ajustado para regenerar o lockfile antes dos testes e gravar a atualização na branch.
