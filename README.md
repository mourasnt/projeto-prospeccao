# Central de Distribuição 3ZX

A operação começa com a tabela `registrations` vazia. Não há importação automática nem registros demonstrativos. As tabelas antigas `drivers` e `settings` permanecem preservadas, fora das consultas e indicadores da operação.

## Acesso

- `/entrar`: login próprio por e-mail e senha.
- `/alterar-senha`: cada usuário altera a própria senha, confirmando a senha atual e repetindo a nova senha (mínimo de 8 caracteres). A troca encerra todas as sessões e exige novo login.
- `/primeiro-acesso`: define a senha do primeiro administrador, exclusivamente para o proprietário já identificado pela plataforma, antes de existir um administrador. Não há senha padrão.
- Administrador inicial: gabrielcesar062814@gmail.com.
- `/usuarios`: apenas o administrador cadastra operadores, ativa/desativa acessos e redefine senhas dos operadores.
- `/cadastro`: inscrição pública, persistida na nova base.

Depois da configuração inicial, os cabeçalhos ChatGPT não autorizam acesso ao painel. O primeiro acesso usa a identidade já existente do proprietário somente para impedir que terceiros criem o administrador. A autenticação normal é pela sessão própria.

Senhas são armazenadas com PBKDF2-SHA256, salt aleatório e 100.000 iterações. Tokens de sessão aleatórios têm apenas seu hash salvo no banco, expiram em 12 horas e usam cookies HttpOnly, Secure e SameSite=Lax. Alterar senha ou desativar operador revoga suas sessões. O login tem limite por e-mail e endereço IP. As APIs verificam a origem de solicitações de escrita.

## Validação e publicação

`node build.mjs` monta o Worker e inclui páginas de login e usuários. `node --test test.mjs dashboard.test.mjs` testa o fluxo com SQLite em memória e a navegação do dashboard. A migração `0001_fresh_start_auth.sql` adiciona as tabelas; não altera nem remove dados antigos.

## Servidor próprio (Portainer + Traefik)

O container Node executa o mesmo código com SQLite (`/data/central.db`) e anexos em disco (`/data/documentos`), no lugar de D1 e R2.

- `npm start` sobe o servidor local (`PORT`, `DATA_DIR` e `ADMIN_EMAIL`/`ADMIN_PASSWORD` no primeiro start).
- `docker build -t central-3zx:latest .` gera a imagem; o stack com labels do Traefik está em `docker-compose.yml`.
- Sem administrador, use `node create-admin.mjs --email ... --password ...` (ou `--reset` para redefinir).
- Passo a passo completo, backup e diagnóstico: `DEPLOY-PORTAINER.md`.


O diretório `independente` é um rascunho anterior de migração para Vercel/Supabase; não é o código do site atualmente publicado.


## Documentos

O formulário recebe múltiplos PDFs, JPGs ou PNGs nas categorias CNH, CRLV, ANTT e comprovante de residência. Limites: 3 arquivos por categoria, 10 MB por arquivo e 40 MB por inscrição. O envio de documentos é opcional.

Os arquivos ficam em R2 privado (binding BUCKET); os metadados ficam em registration_documents. A listagem e os downloads exigem sessão ativa da equipe. Os downloads usam Content-Disposition attachment, nosniff e cache desabilitado. As assinaturas e extensões dos arquivos são verificadas no servidor. A gravação do cadastro e dos metadados ocorre em lote atômico; falhas anteriores ao commit removem os objetos do envio.

A migração 0002_registration_documents.sql adiciona somente a estrutura de metadados. Nenhum documento de teste é inserido na produção.

## Relatório por período e cidade

Em Motoristas concluídos, informe Data inicial e Data final antes de gerar o relatório. O período usa a data de cadastro no horário de Brasília e inclui todo o último dia. É possível informar apenas uma das datas ou deixar ambas vazias para exportar todos os períodos. O CSV combina cidade, cliente, modalidade e busca. O filtro de cidades também está disponível na lista de motoristas.
