# CardDigital GM — implantação e auditoria de segurança

## Estado desta branch

As correções estão isoladas em `correcao-mercadopago-atualizada`. A branch `main` permanece intacta.

## Ordem de implantação

1. Faça backup do banco e confirme que o tenant master `6f4ee596-eb5e-415f-9189-d571ad85ed95` existe.
2. Confirme que `public.app_settings` possui uma linha para esse tenant master.
3. Se estiver montando um banco novo, execute apenas um dos scripts-base (`supabase_schema.sql` ou `db_setup.sql`) e depois os scripts de módulos necessários. Ambos agora incluem o hardening final. Para banco existente, execute os scripts de módulo que faltam e depois siga para o passo 6.
4. Confirme que `public.subscriptions` possui as colunas `tenant_id`, `user_id`, `user_email`, `user_name`, `phone`, `plan_id`, `status`, `gateway`, `starts_at`, `expires_at`, `requested_plan_id`, `requested_at`, `notes` e `updated_at`. `supabase_plans_setup.sql` cria/atualiza essas colunas com policies restritas.
5. Execute `supabase_mercadopago_setup.sql` caso `public.mp_orders` ainda não exista.
6. Execute `supabase_mercadopago_activation_rpc.sql`. Ele cria a tabela de idempotência, verifica/cria o índice único por e-mail e instala a RPC transacional. Se houver e-mails duplicados em `subscriptions`, saneie-os antes de repetir.
7. Para banco existente, execute `supabase_security_hardening.sql` por inteiro, após backup e homologação. Ele substitui policies abertas, restringe acesso multi-tenant, cria a view pública de bio e instala RPCs auxiliares de exclusão com escopo de tenant. Não execute só trechos.
8. O PIN de dispositivo foi separado por usuário e passou a ser armazenado como hash PBKDF2; o antigo PIN global em `localStorage` não é mais aceito. Cada usuário deverá configurar novamente o PIN em Segurança do Dispositivo. A recuperação agora depende do link oficial `PASSWORD_RECOVERY` do Supabase, sem código de emergência gerado no navegador.
9. No Netlify, confirme:
   - `MERCADOPAGO_ACCESS_TOKEN` (Access Token de teste no ambiente de teste).
   - `MERCADOPAGO_WEBHOOK_SECRET` (segredo do mesmo ambiente).
   - `SUPABASE_SERVICE_ROLE_KEY` (somente no servidor; nunca em `VITE_*`).
   - `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (chaves públicas do cliente).
   - `APP_URL=https://carddigitalgmapp.netlify.app`.
10. No Mercado Pago Developers, mantenha o webhook de teste em `https://carddigitalgmapp.netlify.app/api/mercadopago/webhook`.
11. Habilite **Planos e assinaturas** e **Pagamentos**. O primeiro inclui `subscription_preapproval` e `subscription_authorized_payment`; Pagamentos envia `payment`.
12. Publique a branch em um deploy de preview/branch do Netlify. Não faça merge na `main` até passar nos testes.

## Correções incluídas

- Persistência obrigatória do pedido em `mp_orders`; falha no banco não retorna sucesso.
- Ativação/renovação pelo servidor com Service Role e RPC transacional `mp_activate_paid_order`.
- Idempotência por ID de pagamento e bloqueio de reutilização de pagamento em outro pedido.
- Tratamento de cobranças recorrentes e validação do pagamento associado.
- Webhooks com HMAC obrigatório, segredo obrigatório e `x-request-id`.
- Notificações alinhadas às colunas `tenant_id` e `user_email`.
- Remoção do bypass administrativo baseado em `localStorage`; o painel Master exige sessão Supabase válida.
- `PublicBio` consulta `public_bio_settings`, uma view com campos públicos permitidos; a tabela privada `app_settings` não fica exposta a visitantes.
- Policies RLS substituídas por acesso vinculado a tenant; uploads em Storage exigem vínculo com o tenant ou propriedade da pasta.
- RPCs auxiliares de exclusão definitiva recebem o tenant ativo e validam membership; as telas atuais de clientes/orçamentos/despesas continuam usando exclusão direta protegida por RLS.
- Remoção da senha padrão conhecida do script `db_setup.sql`.
- `.env` removido da branch e arquivos locais de ambiente adicionados ao `.gitignore`.

## Testes antes de produção

- GET `/api/mercadopago/status`: `configured: true`, `mode: sandbox` e `webhookSecretConfigured: true`.
- Criar checkout de teste e confirmar pedido em `public.mp_orders`.
- Pagamento de teste aprovado: confirmar linha em `mp_processed_payments`, assinatura em `public.subscriptions` e usuário no painel.
- Reenviar webhook: expiração não pode avançar novamente.
- Nova cobrança recorrente aprovada: expiração deve avançar uma única vez.
- Webhook com assinatura inválida: HTTP 401.
- Testar dois usuários em tenants diferentes: um não pode ler/alterar registros do outro.
- Testar bio pública sem login: apenas dados publicados devem aparecer.
- Testar upload e exclusão de arquivos em tenants distintos.
- Testar o PIN de dispositivo, a recuperação por e-mail e as exclusões individuais/esvaziamento da lixeira no tenant ativo.

## Alertas de segurança

- O repositório público teve um arquivo `.env` versionado com `VITE_GEMINI_API_KEY`. Considere a chave exposta: revogue/rotacione no Google AI Studio/Google Cloud. Remover o arquivo na branch não apaga commits antigos nem a `main`; mantenha o repositório privado até rotacionar a chave e remover o histórico sensível.
- `VITE_SUPABASE_ANON_KEY`, Firebase Web API Key e VAPID public key são valores de cliente; não confundir com Service Role, Access Token, Webhook Secret ou VAPID private key.
- A view pública remove chaves administrativas conhecidas do JSON de bio, mas revise os novos campos adicionados ao `bio_config` antes de guardar dados privados nele.
- O SQL não foi executado no banco real. A migração precisa ser testada em homologação com backup antes de produção.

## Verificação automatizada

Foi adicionado `.github/workflows/ci.yml` para instalar dependências, sincronizar `package-lock.json`, executar o build de produção e verificar TypeScript. Consulte o GitHub Actions para o resultado mais recente.
