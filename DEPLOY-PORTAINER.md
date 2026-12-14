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
`tls=true` e prioridade 200. O certificado usa o resolver de certificado **padrão** do
Traefik; se o seu Traefik não tiver um resolver padrão, acrescente esta label ao serviço:

```yaml
- "traefik.http.routers.central-3zx.tls.certresolver=SEU_RESOLVER"
```

## 2. Criar o stack pelo repositório (build automático)

O `docker-compose.yml` já traz `build: .` (sem `image:`): o Portainer clona o código do
GitHub, monta a imagem e sobe o container. Em cada **Pull and redeploy** o código novo é
baixado e a imagem é recompilada.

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
| `CENTRAL_HOST` | `prospeccao.3zx.com.br` | host que chega no Traefik (o mesmo publicado no Cloudflare) |
| `PUBLIC_ORIGIN` | `https://prospeccao.3zx.com.br` | URL pública; deixe vazio se o proxy preserva o Host |
| `CENTRAL_PATH` | vazio | só para publicar em subcaminho (ex.: `/prospeccao`) |
| `TRAEFIK_NETWORK` | `proxy` | rede externa onde o Traefik escuta |
| `ADMIN_EMAIL` | seu e-mail | cria o primeiro administrador |
| `ADMIN_PASSWORD` | senha forte (8+) | idem |
| `ADMIN_NAME` | `Gabriel Cesar` | nome exibido |

> Se o repositório virar privado, ative **Authentication** no stack do Portainer com um
> token do GitHub (escopo `repo`).

## 4. Primeiro acesso

1. Abra `https://prospeccao.3zx.com.br/entrar`.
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

## 5. Apontar o domínio na Cloudflare (túnel + hostname público)

**O erro "Host Error" vem do Cloudflare Tunnel, não do container.** Ele aparece quando a
requisição chega ao túnel com um `Host` que não está na lista de hostnames publicados —
por exemplo `prospeccao.3zx.com.br` chegando numa origem que só conhece
`origin-a.3zx.com.br`. O Traefik nem chega a ver o pedido.

O `origin-a` que o dash usa está atrás de túnel; o Load Balancer apenas repassa o
hostname dele (`distribuicao.3zx.com.br`) para a origem. Portanto, para a Central o
passo obrigatório é publicar o hostname no túnel:

1. **Zero Trust → Networks → Tunnels → túnel que atende o `origin-a` → Public Hostname →
   Add a public hostname**:
   - Subdomain: `prospeccao` · Domain: `3zx.com.br`
   - Service: **o mesmo que o `origin-a` usa** (ex.: `http://traefik:80`)
2. Se o Cloudflare reclamar de **"An A, AAAA, or CNAME record with that host already
   exists"**, apague antes o registro `A prospeccao` criado anteriormente (DNS → Records).
   O hostname do túnel cria o registro correto sozinho.
3. **Não** preencha override de `Host` no endpoint do pool. O app roteia pelo próprio
   hostname (`Host(prospeccao.3zx.com.br)`); com override para `origin-a` o túnel não
   encontra a rota e volta o mesmo "Host Error".
4. **SSL/TLS → Overview**: modo **Full** ou **Full (strict)** — nunca "Flexible"
   (com Flexible o Traefik recebe `X-Forwarded-Proto: http` e o login falha).

### Opcional: manter o Load Balancer (como o dash)

Se quiser o monitoramento do LB, crie o load balancer com hostname
`prospeccao.3zx.com.br` e pool **igual ao do dash**. O LB entrega a requisição ao túnel
com `Host=prospeccao.3zx.com.br`, que agora existe — funciona. O que **não** funciona é
apontar o pool com override de Host para `origin-a`.

### Como saber em qual camada está o problema

No servidor (fora do Cloudflare), falando direto com o Traefik:

```bash
curl -s -o /dev/null -w '%{http_code}\n' \
  -H 'Host: prospeccao.3zx.com.br' http://127.0.0.1/entrar
```

- responde `200` → container + Traefik estão certos; o problema é Cloudflare (hostname
  do túnel, LB ou registro DNS);
- responde `404` → o roteador do Traefik não casou: confira `CENTRAL_HOST` e se o
  container está na rede `proxy`;
- não conecta → Traefik/porta 80 do host.

E no túnel:

```bash
docker logs <container-do-cloudflared> --tail 50
```

A URL pública final é:

```
https://prospeccao.3zx.com.br/
```

> O `curl` de fora recebe o desafio "Just a moment..." da Cloudflare (há um Managed
> Challenge na zona) — isso não é erro do app. Valide pelo navegador. Se o desafio
> atrapalhar o formulário público de cadastro, revise **Security → WAF/Bot Fight Mode**
> para esse hostname.

### Modo alternativo: subcaminho em `origin-a`

Se preferir `https://origin-a.3zx.com.br/prospeccao/`, defina
`CENTRAL_HOST=origin-a.3zx.com.br`, `CENTRAL_PATH=/prospeccao`,
`PUBLIC_ORIGIN=https://prospeccao.3zx.com.br` e troque o roteador pelas labels do bloco
comentado no fim do `docker-compose.yml`. O `BASE_PATH` do app cobre links, redirects e
downloads, mas esse modo depende de o `Host` público chegar correto ao app.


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
(ou `docker compose up -d --build` com SSH). O Portainer baixa o código novo e recompila
a imagem (o compose tem `build: .`). Se a imagem não for reconstruída, force:

```bash
docker compose -p central-3zx up -d --build
```

O volume é preservado e as migrações novas rodam sozinhas no start.

## 8. Se algo não funcionar

| Sintoma | Causa provável |
|---|---|
| "Bad gateway – Host Error" | o túnel recebeu um `Host` que não está nos *Public hostnames*: publique `prospeccao.3zx.com.br` no mesmo túnel do `origin-a` (seção 5) e não use override de Host no pool |
| nome `central-3zx` já em uso ao criar o stack | ainda existe um container/stack antigo com esse nome: remova o stack antigo no Portainer antes de criar o novo |
| 404 do Traefik | `CENTRAL_HOST` diferente do hostname publicado, container fora da rede do Traefik ou `traefik.enable` desligado |
| `pull access denied for central-3zx` | o stack foi criado por **Web editor** sem imagem no servidor; use o método **Repository** (seção 2), que constrói a imagem |
| 502 Bad Gateway | rede `TRAEFIK_NETWORK` errada ou container não iniciou (veja os logs no Portainer) |
| 403 "Origem não autorizada" ao entrar | o proxy trocou o `Host` (ex.: override para `origin-a`): defina `PUBLIC_ORIGIN=https://prospeccao.3zx.com.br` no stack, ou remova o override |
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
