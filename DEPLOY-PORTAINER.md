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

## 2. Levar o código e gerar a imagem

### Opção A — com SSH (mais simples)

Copie a pasta do projeto para o servidor (rsync, scp ou Git) e rode:

```bash
cd central-distribuicao
docker build -t central-3zx:latest .
```

### Opção B — só pelo Portainer (sem SSH)

No seu Windows, gere um pacote do contexto de build (sem os `.tar.gz` antigos):

```powershell
tar -czf central-3zx-build.tar.gz --exclude=dist --exclude=.git --exclude=independente --exclude="*.tar.gz" .
```

No Portainer: **Images → Build a new image → Upload**, envie o `central-3zx-build.tar.gz`
e use a tag `central-3zx:latest`.

> O build baixa `node:24-alpine` do Docker Hub. Se o servidor não tiver internet, faça o
> build em outra máquina e transfira com `docker save` / `docker load`.

## 3. Criar o stack no Portainer

**Stacks → Add stack**, nome `central-3zx`, método **Web editor**. Cole o conteúdo de
`docker-compose.yml` e preencha as variáveis de ambiente do stack:

| Variável | Exemplo | Para quê |
|---|---|---|
| `CENTRAL_HOST` | `prospeccao.3zx.com.br` | domínio público (obrigatório) |
| `TRAEFIK_NETWORK` | `proxy` | rede externa onde o Traefik escuta |
| `ADMIN_EMAIL` | seu e-mail | cria o primeiro administrador |
| `ADMIN_PASSWORD` | senha forte (8+) | idem |
| `ADMIN_NAME` | `Gabriel Cesar` | nome exibido |

Clique em **Deploy the stack**.

Se preferir pela linha de comando:

```bash
cp .env.example .env      # edite os valores
docker compose --env-file .env up -d
```

## 4. Primeiro acesso

1. Abra `https://SEU_DOMINIO/entrar`.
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

## 5. Backup e restauração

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

## 6. Atualizar o sistema

```bash
docker build -t central-3zx:latest .
```

No Portainer, abra o stack e use **Update the stack** (ou `docker compose up -d`).
O volume é preservado e as migrações novas rodam sozinhas no start.

## 7. Se algo não funcionar

| Sintoma | Causa provável |
|---|---|
| 404 do Traefik | `CENTRAL_HOST` diferente, container fora da rede do Traefik ou `traefik.enable` desligado |
| `pull access denied for central-3zx` | a imagem ainda não existe no servidor: faça **Images → Build a new image** (upload do `central-3zx-build.tar.gz`) ou `docker build -t central-3zx:latest .` antes de subir o stack |
| 502 Bad Gateway | rede `TRAEFIK_NETWORK` errada ou container não iniciou (veja os logs no Portainer) |
| Certificado não emitido | DNS ainda não aponta para o servidor ou o Traefik não tem resolver padrão (adicione a label `tls.certresolver`) |
| Login volta para `/entrar` | acesso por HTTP: o cookie é `Secure` e o navegador descarta. Use HTTPS; se houver outro proxy antes do Traefik, garanta `X-Forwarded-Proto` |
| "Muitas tentativas" | limite de 15 minutos por e-mail/IP (IP vem de `X-Forwarded-For`) |
| Erro ao enviar anexo | volume sem permissão de escrita (o container roda como usuário `node`) |

Logs: **Portainer → Containers → central-3zx → Logs**.

> Rode **uma única réplica**. SQLite é um arquivo local; duas instâncias no mesmo volume
> brigam por escrita.

## 8. Migrar dados antigos do Cloudflare (opcional)

Só faça isso se existirem cadastros reais na versão publicada. O export do D1 é SQLite:

```bash
npx wrangler d1 export <NOME_DO_BANCO> --remote --output dados.sql
```

Importe **em um banco vazio** (o arquivo traz os `CREATE TABLE`). Os anexos ficam no R2
e precisam ser baixados à parte; sem isso, os cadastros aparecem, mas sem documentos.
