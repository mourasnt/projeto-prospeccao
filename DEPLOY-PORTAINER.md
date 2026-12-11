# Publicar a Central no Portainer (servidor próprio com Traefik)

O código continua sendo o mesmo Worker. O container adiciona uma camada Node que roda
esse código com **SQLite em arquivo** e **anexos em disco**, no lugar do D1 e do R2 do
Cloudflare. O navegador fala HTTPS com o Traefik; o container só escuta HTTP na porta
interna 8080.

Tudo que o app grava fica no volume Docker **`central-3zx-data`**:

- `/data/central.db` — banco (SQLite, com WAL)
- `/data/documentos/registrations/...` — PDFs, JPGs e PNGs enviados

## 1. Antes de começar

No servidor você precisa de:

- Docker + Portainer funcionando;
- Traefik já no ar, com a rede Docker dele e os nomes de entrypoint/resolver;
- um domínio (ou subdomínio) apontando para o servidor.

Descubra os nomes usados pelo seu Traefik:

```bash
docker network ls       # no seu caso, a rede se chama proxy
```

O stack já vem no padrão do `argos-prod`: rede externa `proxy`, entrypoint `websecure`,
`tls=true` e prioridade 10. O certificado usa o resolver de certificado **padrão** do
Traefik; se o seu Traefik não tiver um resolver padrão, acrescente esta label ao serviço:

```yaml
- "traefik.http.routers.central-3zx.tls.certresolver=SEU_RESOLVER"
```

## 2. Criar o stack pelo repositório (build automático)

O `docker-compose.yml` já traz `build: .` e `pull_policy: build`: o Portainer clona o
código do GitHub, monta a imagem e sobe o container — e **recompila a cada
"Pull and redeploy"**.

No Portainer:

1. **Stacks → Add stack**
2. Build method: **Repository**
3. Nome: `central-3zx`
4. Repository URL: `https://github.com/mourasnt/projeto-prospeccao`
5. Reference: `refs/heads/main`
6. Compose path: `docker-compose.yml`
7. Em **Environment variables**, preencha a tabela da seção 3
8. **Deploy the stack**

> O build baixa `node:24-alpine` do Docker Hub. Se o servidor não tiver internet, faça o
> build em outra máquina e transfira com `docker save` / `docker load`.

### Alternativa com SSH

```bash
git clone https://github.com/mourasnt/projeto-prospeccao.git
cd projeto-prospeccao
docker compose --env-file .env up -d --build   # após criar o .env a partir do .env.example
```

## 3. Variáveis de ambiente do stack

| Variável | Exemplo | Para quê |
|---|---|---|
| `CENTRAL_HOST` | `origin-a.3zx.com.br` | host que chega no Traefik (igual ao dash) |
| `CENTRAL_PATH` | `/prospeccao` | subcaminho público |
| `TRAEFIK_NETWORK` | `proxy` | rede externa onde o Traefik escuta |
| `ADMIN_EMAIL` | seu e-mail | cria o primeiro administrador |
| `ADMIN_PASSWORD` | senha forte (8+) | idem |
| `ADMIN_NAME` | `Gabriel Cesar` | nome exibido |

> Se o repositório virar privado, ative **Authentication** no stack do Portainer com um
> token do GitHub (escopo `repo`).

## 4. Primeiro acesso

1. Abra `https://prospeccao.3zx.com.br/prospeccao/entrar`.
2. Entre com `ADMIN_EMAIL` e `ADMIN_PASSWORD`.
3. Troque a senha em **Alterar senha** (`/alterar-senha`).
4. Remova `ADMIN_PASSWORD` das variáveis do stack e clique em **Update the stack**.
   O administrador já existe; a variável não tem mais efeito.

Se o administrador não foi criado (variáveis vazias), rode:

```bash
docker exec -it central-3zx node create-admin.mjs \
  --email admin@exemplo.com --password "senha-com-8-ou-mais"
```

Esqueceu a senha? Redefina e derrube as sessões:

```bash
docker exec -it central-3zx node create-admin.mjs --reset --password "NovaSenha123"
```

## 5. Apontar o domínio na Cloudflare (Load Balancer, igual ao dash)

O dash usa: **Load Balancer** com hostname `distribuicao.3zx.com.br` → pool cuja origem
é `origin-a.3zx.com.br` (o servidor onde o Traefik escuta). A Central segue o mesmo
modelo, em outro hostname e outro caminho:

1. No painel da Cloudflare → **Traffic → Load Balancing → Load balancers → Create**:
   - Load balancer hostname: `prospeccao.3zx.com.br`
   - Pool: **o mesmo pool do dash** (origem `origin-a.3zx.com.br`)
   - Demais opções: copie do load balancer do dash (monitor, TTL, sessão).
2. Confirme em **SSL/TLS → Overview** que o modo é **Full** ou **Full (strict)** —
   nunca "Flexible": com Flexible o Traefik recebe `X-Forwarded-Proto: http` e o login
   falha na verificação de origem.
3. A URL pública da Central fica:

   ```
   https://prospeccao.3zx.com.br/prospeccao/
   ```

   O Traefik roteia por `Host(origin-a.3zx.com.br) + PathPrefix(/prospeccao)` e remove o
   prefixo antes do container (mesmo mecanismo do dash em `/distribuicao`).
4. Valide abrindo a URL acima em navegador comum — o `curl` recebe o desafio
   "Just a moment..." do Cloudflare e não passa (esperado).

> Se um dia o acesso mudar para subdomínio próprio (DNS `A` proxado direto para o
> servidor), basta alterar `CENTRAL_HOST`/`CENTRAL_PATH` no stack: com
> `CENTRAL_PATH=/` e `CENTRAL_HOST=prospeccao.3zx.com.br` o app volta a responder na
> raiz do subdomínio.

## 6. Backup e restauração

Backup com o container parado (evita cópia inconsistente do SQLite):

```bash
docker stop central-3zx
docker run --rm -v central-3zx-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/central-3zx-$(date +%F-%H%M).tar.gz -C /data .
docker start central-3zx
```

Restaurar:

```bash
docker stop central-3zx
docker run --rm -v central-3zx-data:/data -v "$PWD":/backup alpine \
  sh -c "rm -rf /data/* && tar xzf /backup/central-3zx-AAAA-MM-DD-HHMM.tar.gz -C /data"
docker start central-3zx
```

O volume aparece no Portainer em **Volumes → central-3zx-data**.

## 7. Atualizar o sistema

Depois de um novo push no GitHub, abra o stack no Portainer e use **Pull and redeploy**
(ou `docker compose up -d --build` com SSH). Como o compose usa `pull_policy: build`, a
imagem é recompilada com o código novo. O volume é preservado e as migrações novas rodam
sozinhas no start.

## 8. Se algo não funcionar

| Sintoma | Causa provável |
|---|---|
| 404 / "Host Error" no acesso | host ou caminho fora da regra: o LB precisa enviar `Host=origin-a.3zx.com.br` e a URL precisa conter `/prospeccao`; confira `CENTRAL_HOST` e `CENTRAL_PATH` do stack |
| 404 do Traefik | `CENTRAL_HOST` diferente, container fora da rede do Traefik ou `traefik.enable` desligado |
| `pull access denied for central-3zx` | o stack foi criado por **Web editor** sem imagem no servidor; use o método **Repository** (seção 2), que constrói a imagem |
| erro em `pull_policy: build` | docker compose antigo no servidor: remova a linha `pull_policy: build` e use **Pull and redeploy**/`up -d --build` manualmente, ou atualize o Docker |
| 502 Bad Gateway | rede `TRAEFIK_NETWORK` errada ou container não iniciou (veja os logs no Portainer) |
| Certificado não emitido | DNS ainda não aponta para o servidor ou o Traefik não tem resolver padrão (adicione a label `tls.certresolver`) |
| Login volta para `/entrar` | acesso por HTTP: o cookie é `Secure` e o navegador descarta. Use HTTPS; se houver outro proxy antes do Traefik, garanta `X-Forwarded-Proto` |
| "Muitas tentativas" | limite de 15 minutos por e-mail/IP (IP vem de `X-Forwarded-For`) |
| Erro ao enviar anexo | volume sem permissão de escrita (o container roda como usuário `node`) |

Logs: **Portainer → Containers → central-3zx → Logs**.

> Rode **uma única réplica**. SQLite é um arquivo local; duas instâncias no mesmo volume
> brigam por escrita.

## 9. Migrar dados antigos do Cloudflare (opcional)

Só faça isso se existirem cadastros reais na versão publicada. O export do D1 é SQLite:

```bash
npx wrangler d1 export <NOME_DO_BANCO> --remote --output dados.sql
```

Importe **em um banco vazio** (o arquivo traz os `CREATE TABLE`). Os anexos ficam no R2
e precisam ser baixados à parte; sem isso, os cadastros aparecem, mas sem documentos.
