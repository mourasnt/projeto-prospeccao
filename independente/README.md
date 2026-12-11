# Central 3ZX independente

Versão para hospedagem Vercel e banco PostgreSQL Supabase, sem autenticação ChatGPT.

- `/cadastro`: inscrição pública, com validação no servidor.
- `/entrar`: acesso por e-mail e senha do Supabase Auth.
- `/`: painel restrito aos usuários de `distribution_admins`.
- Dados persistidos em `distribution_drivers`, com RLS e políticas de acesso.

## Estado da migração

Código preparado; 6 testes locais passaram. O banco `avrpbzxhlbpgmincewzn` voltou a responder após acesso direto aos serviços. A migração `create_distribution_central` foi aplicada: `distribution_admins` e `distribution_drivers` existem, com RLS. Nenhuma tabela anterior foi alterada. A consulta confirmou a tabela de motoristas vazia. O proprietário ainda não tem usuário em Supabase Auth; primeiro acesso e migração dos dados continuam pendentes.

Bloqueio atual: em 30/11/2026, a Vercel recusou POST /v11/projects para `3zx-central-distribuicao`, equipe `team_mks6hkGMswki2STaxREJFAJX` (Caieiras), com HTTP 403: sem permissão para criar projeto. O CLI Vercel não está instalado. Nenhum novo projeto/deployment Vercel foi criado; o site antigo permanece no ar.

## Publicação após restabelecer o banco

1. Não reaplicar `schema.sql`: a migração já foi aplicada com sucesso.
2. Criar/confirmar o usuário de aplicação do proprietário no Supabase Auth e inserir seu UUID em `distribution_admins` após confirmar o e-mail. A senha é definida pelo proprietário, nunca no código. Ainda é necessário preparar o fluxo de primeiro acesso.
3. Executar os advisors de segurança e testar as políticas com usuários anônimo e administrativo.
4. Migrar os registros atuais do D1, preservando alterações e novas inscrições. `worker/seed.json` é apenas a importação inicial e não substitui exportação atual do banco online.
5. Configurar `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` na Vercel. Não é necessária chave service_role.
6. Criar um projeto Vercel específico para a Central, na equipe Caieiras; não substituir o site existente `3zx-transportes`.
7. Rodar `npm test` e `npm run build`, publicar e validar inscrição, login, listagem e atualização no endereço real.

As sessões duram no máximo uma hora e exigem novo login ao expirar.
