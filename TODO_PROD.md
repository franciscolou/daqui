# Pendências antes de produção

Escopo: backend + web. **Não inclui publicação nas lojas iOS/Android** (EAS Build/Submit, contas de desenvolvedor, metadata) — isso é outra frente, tratada separadamente.

## ✅ Já resolvido

- Banco: Postgres (produção), `DATABASE_URL` já configurável por env var.
- `SECRET_KEY`, `ENVIRONMENT`, CORS — configurados/documentados.
- Uploads de mídia: Cloudflare R2 configurado e testado (via `r2.dev`, ver pendência de domínio abaixo).
- Geocoding sob carga: cache persistente de bairros vizinhos (`geo_cache`), fallback pro HERE no reverse geocode, retry+coalescência no Overpass.
- Pagamento: migrado de Stripe pra Asaas (PIX + cartão parcelado), testado em sandbox, sem vazamento de erro interno em produção.
- Bug de seeds: `app/models/__init__.py` corrigido (scripts standalone quebravam antes de rodar qualquer seed).
- Redis: **não é necessário agora** — só vira pendência se decidirmos ir de múltiplas réplicas (hoje o plano é 1 instância vertical bem dimensionada).

## 🔴 Bloqueador central: domínio próprio

Vários itens abaixo dependem só disso. Sem domínio, ficam presos:
- Retorno do checkout do Asaas, derivado do `BASE_URL` (Asaas rejeita `localhost`, confirmado testando)
- Webhook do Asaas (precisa de URL pública)
- `R2_PUBLIC_URL` custom (hoje usa `r2.dev`, que é rate-limited — "should only be used for development")
- Verificação de domínio no Resend (e-mail transacional)
- `BASE_URL` de produção (origem única: app em `/`, API em `/api/v1`, moderação em `/admin`, anúncios em `/ads`)

## Infra / deploy do backend

- [ ] Escolher e provisionar onde hospedar (recomendado: 1 instância vertical bem dimensionada — 2-4 vCPU/4-8GB é de sobra pra 1000 conexões simultâneas; não precisa multi-réplica pra isso)
- [ ] Auto-restart do processo (systemd `Restart=always` ou restart policy do Docker/plataforma escolhida) — é o que dá a maior parte da "confiabilidade" numa instância única
- [ ] Rodar `alembic upgrade head` no banco de produção
- [ ] Preencher as env vars de produção (ver seção abaixo)
- [x] CORS: fora de `development` só aceita o `BASE_URL` (app e painéis estão na mesma origem da API)
- [ ] Subir o `deploy/Caddyfile` (HTTPS automático, origem única) com o build de `deploy/build-web.sh` e o uvicorn com `--proxy-headers --forwarded-allow-ips=127.0.0.1`
- [ ] Apontar `EXPO_PUBLIC_API_URL`/`EXPO_PUBLIC_ADS_API_URL` do **build nativo** (EAS) pra `<BASE_URL>/api/v1` — a web já usa a própria origem

## Variáveis de ambiente — o que falta valor real

| Variável | Estado atual | O que falta |
|---|---|---|
| `ASAAS_API_KEY` | chave **sandbox** (`$aact_hmlg_...`) | trocar pela chave de **produção** (`$aact_prod_...`), de uma conta Asaas de produção separada |
| Chave PIX no Asaas | criada só no **sandbox** | criar de novo na conta de **produção** (Pix → Minhas Chaves) — sandbox e produção são contas independentes |
| `ASAAS_WEBHOOK_TOKEN` | vazio | escolher um valor forte, configurar o Webhook no dashboard do Asaas (produção) apontando pra `{BASE_URL}/api/v1/ads/webhook/asaas`, evento `PAYMENT_CONFIRMED` |
| `RESEND_API_KEY` | vazio (e-mail só loga no console) | conta Resend real + domínio verificado |
| `EMAIL_FROM` | `Daqui <team.daqui@gmail.com>` | precisa ser um endereço do **domínio verificado** no Resend — não dá pra verificar `gmail.com` (não é seu), então isso muda quando tiver domínio próprio |
| `R2_PUBLIC_URL` | `pub-....r2.dev` | conectar domínio customizado (`media.daqui.com` ou similar) no bucket R2 — `r2.dev` é rate-limited, não é pra produção |
| `BASE_URL` | `http://localhost:8080` (gateway de dev) | domínio de produção — dele saem o link de redefinição de senha, os convites de staff (`/admin`, `/ads`), o retorno do checkout do Asaas (`/advertise/checkout...`) e os links assinados de mídia |
| `MESSAGE_ENCRYPTION_KEY` | vazia (dev deriva do `SECRET_KEY`) | gerar 32 bytes aleatórios em base64 (comando no `.env.example`), **guardar uma cópia fora do servidor** (sem ela as mensagens ficam ilegíveis) e só então rodar `alembic upgrade head` em produção, que cifra o que já existir com essa chave. A API não sobe em produção sem ela |
| `R2_PRIVATE_BUCKET_NAME` | vazio | criar um segundo bucket R2 **sem** acesso público, para fotos e vídeos de conversas (links assinados). A API não sobe em produção com R2 configurado e sem ele |
| `SECRET_KEY` | valor real gerado | ✅ ok, só confirmar que é diferente entre ambientes se houver staging |
| `HERE_API_KEY` | preenchida | ✅ ok — mas o free tier específico do plano de Geocoding & Search nunca foi confirmado por documentação; checar limite na conta antes de depender disso sob carga real |
| `GOOGLE_WEB_CLIENT_ID` | preenchida | parece ok, mas **login com Google nunca foi testado de ponta a ponta** nesta sessão — vale validar antes do lançamento |

## Observabilidade

- [ ] Configurar Sentry (ou equivalente) — hoje não existe captura de erro nenhuma
- [ ] Configurar healthcheck (endpoint simples que o supervisor/plataforma usa pra saber se o processo está de pé)

## Teste de carga

- [ ] Provisionar a infra de produção primeiro (não adianta testar antes disso)
- [ ] Rodar um teste de carga (k6/locust) simulando ~1000 conexões simultâneas (REST + WebSocket) **contra a infra de produção, antes de anunciar/abrir pro público**
- [ ] Validar: latência, taxa de erro, uso de CPU/RAM, se as conexões WS aguentam

## Pendências conhecidas, mas conscientemente adiadas

- **Túnel ngrok pra testar checkout/webhook localmente**: não fizemos — decidimos esperar o domínio em vez de testar via túnel.
- **Redis / múltiplas réplicas**: só necessário se o plano de infra mudar de "1 instância vertical" pra "múltiplas réplicas atrás de load balancer".
- **Página pública do relatório de transparência**: o gerador existe (painel → Transparência, texto pronto em pt/en), mas ainda não há página pública para publicá-lo no app/site. O primeiro relatório só é devido depois de um ano de operação; um caminho simples é um terceiro tipo de documento no sistema dos termos (`legal.py`).
- **Preservação legal só cobre conteúdo removido pela moderação**: se o próprio autor apagar um post que é objeto de ordem de preservação, ele some na hora (`daos/post.py::delete`). Raro, mas uma ordem que chegue antes da remoção exige remover/preservar pelo painel primeiro.
- **Criptografia ponta a ponta das mensagens**: hoje o texto é cifrado em repouso pelo backend (protege contra vazamento do banco/backup, não contra quem opera o servidor). Plano completo e motivos do adiamento em `docs/e2ee-mensagens.md`.
- **Fallback do Overpass pra HERE** (bairros vizinhos): avaliado e descartado — coalescência + retry já cobrem o cenário de concorrência sem custo de chamada paga extra.
