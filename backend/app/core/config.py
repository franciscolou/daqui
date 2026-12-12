from pathlib import Path

from pydantic_settings import BaseSettings

# Diretório onde ficam os uploads (ex.: fotos de perfil). Servido em /uploads.
UPLOAD_DIR = Path(__file__).resolve().parent.parent.parent / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

# Mídia de conversas (DM e grupo) sem R2 configurado. Fora de UPLOAD_DIR de
# propósito: aquele é servido aberto em /uploads, este só sai por link
# assinado (ver core/private_media.py).
PRIVATE_UPLOAD_DIR = Path(__file__).resolve().parent.parent.parent / "private_uploads"
PRIVATE_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

# Posts (ver services/post.py)
# Post importante notifica na hora os moradores do bairro e quem está nele
# agora — limite pra não virar spam de notificação (ver contagem em
# create_post/get_important_quota).
MAX_IMPORTANT_POSTS_PER_MONTH = 2
# Por quanto tempo a última localização vista (User.current_neighborhood_at)
# ainda conta como "está no bairro" pro aviso de post importante.
IMPORTANT_POST_PRESENCE_WINDOW_HOURS = 3
# A partir do 4º curtidor (total > este limite), as notificações de curtida
# de um mesmo post mesclam numa só, estilo Instagram (menos poluição na aba
# de novidades). Abaixo disso cada curtida ainda gera sua própria notificação.
LIKE_MERGE_THRESHOLD = 3
MAX_MEDIA_ITEMS = 10

# Impressões de post (ver models/post.py::PostImpression, POST /posts/impressions)
# Máximo de ids por lote — o app acumula o que entrou na tela e manda junto.
POST_IMPRESSIONS_MAX_BATCH = 100

# Feed (ver services/post.py::get_feed)
# Meia-vida da recência: quanto tempo até o "peso" de um post cair pela
# metade — mantém posts novos em vantagem forte sobre antigos mesmo com
# popularidade/afinidade alta.
FEED_RECENCY_HALF_LIFE_HOURS = 30.0
# Engajamento (curtidas/comentários/compartilhamentos) que compõe o boost de
# popularidade — comentário e compartilhamento pesam mais que curtida por
# exigirem mais esforço/intenção de quem interagiu.
FEED_ENGAGEMENT_WEIGHT_LIKE = 1.0
FEED_ENGAGEMENT_WEIGHT_COMMENT = 2.0
FEED_ENGAGEMENT_WEIGHT_SHARE = 2.0
# Escala do boost log1p(engajamento) aplicado ao score final.
FEED_POPULARITY_BOOST_WEIGHT = 0.35
# Personalização: quanto o histórico do próprio usuário (curtidas/comentários/
# reposts dados, DMs, grupos em comum) empurra um post pra cima. Janela de
# lookback pra afinidade não acumular pra sempre e ficar refletindo interesse
# recente do usuário.
FEED_PERSONALIZATION_LOOKBACK_DAYS = 90
FEED_AUTHOR_AFFINITY_WEIGHT_LIKE = 1.0
FEED_AUTHOR_AFFINITY_WEIGHT_COMMENT = 2.0
FEED_AUTHOR_AFFINITY_WEIGHT_SHARE = 2.0
# Bônus fixo de afinidade por autor quando o usuário já trocou DM com ele ou
# está no mesmo grupo — proxy de laço social, já que o app não tem "seguir".
FEED_AUTHOR_AFFINITY_DM_BONUS = 3.0
FEED_AUTHOR_AFFINITY_GROUP_BONUS = 1.5
FEED_AUTHOR_AFFINITY_BOOST_WEIGHT = 0.25
FEED_CATEGORY_AFFINITY_BOOST_WEIGHT = 0.15
# Teto do boost de personalização combinado (afinidade por autor + por
# categoria) — garante que recência e popularidade continuem sendo os
# fatores dominantes do score, não a personalização.
FEED_PERSONALIZATION_MAX_BOOST = 1.5

# Vendas (ver services/post.py::create_post, models/post.py::Post.product_name)
SALE_MIN_PHOTOS = 1
SALE_PRODUCT_NAME_MAX_LENGTH = 120

# Eventos (ver models/event_type.py, services/event_type.py, services/post.py::create_post)
# Tipo de evento é uma tag livre criada pelos próprios usuários ("Esporte",
# "Shows"...) — fica disponível pra todo mundo assim que o primeiro evento a usa.
EVENT_TYPE_NAME_MAX_LENGTH = 30
EVENT_TYPES_MAX_PER_EVENT = 5
# Paleta das tags de tipo de evento: a cor de cada tipo é escolhida UMA vez,
# na criação, por um hash estável do nome normalizado (ver
# core/text.py::stable_hash) — mesma tag, mesma cor em qualquer tela. Tons
# médios, legíveis como texto tanto no tema claro quanto no escuro; sem
# vermelho (reservado pra "importante"). Espelhada em
# frontend/constants/config.ts (EVENT_TYPE_COLORS), mesma ordem.
EVENT_TYPE_COLORS = [
    "#8B5CF6",
    "#EC4899",
    "#F97316",
    "#0EA5E9",
    "#0D9488",
    "#16A34A",
    "#D97706",
    "#6366F1",
    "#C026D3",
    "#0891B2",
    "#65A30D",
]
# Quantos tipos o dropdown/filtro devolve por busca (GET /event-types).
EVENT_TYPE_SEARCH_LIMIT = 20

# Mapa (ver services/post.py::get_map_posts)
# Teto de pins por recorte visível e de resultados da busca global do mapa.
MAP_BOUNDS_LIMIT = 300
MAP_SEARCH_LIMIT = 60

# Denúncias e chamados de suporte (ver schemas/{attachment,report,support_ticket}.py)
TICKET_MAX_ATTACHMENTS = 3
TICKET_MAX_SUBJECT_LENGTH = 120  # chamado de suporte
TICKET_MAX_MESSAGE_LENGTH = 2000  # chamado de suporte
TICKET_MAX_RESPONSE_LENGTH = 2000  # resposta do moderador ao chamado
REPORT_MAX_COMMENT_LENGTH = 3000  # denúncias

# Lixeira da moderação (ver services/trash.py): conteúdo removido fica
# restaurável por este prazo e depois é eliminado de vez, salvo preservação
# legal (ModerationAction.legal_hold). Prometido na política de privacidade.
TRASH_RETENTION_DAYS = 60

# Relatório de transparência (ver services/transparency.py): os dias do
# período são contados neste fuso.
TRANSPARENCY_REPORT_TIMEZONE = "America/Sao_Paulo"

# Termos de uso e política de privacidade editáveis pelo Owner (ver
# services/legal.py). Teto por idioma de cada documento.
LEGAL_DOCUMENT_MAX_LENGTH = 100_000

# Mídia de conversas por link assinado (ver core/private_media.py). O link
# vale no mínimo TTL segundos; a expiração é arredondada para o próximo
# múltiplo de BUCKET, para o mesmo arquivo manter a mesma URL durante esse
# intervalo (senão o cache de imagem do app nunca acertaria). Com R2, o
# endpoint do link redireciona para uma URL pré-assinada do bucket privado,
# válida por REDIRECT segundos.
MESSAGE_MEDIA_URL_TTL_SECONDS = 6 * 3600
MESSAGE_MEDIA_URL_BUCKET_SECONDS = 3600
MESSAGE_MEDIA_R2_REDIRECT_SECONDS = 300

# Realtime (ver core/typing_registry.py, routers/ws.py)
# Uma entrada de "digitando" expira sozinha após TYPING_TTL_SECONDS sem novo
# aviso — não precisa de limpeza explícita, só filtramos pela idade na leitura.
TYPING_TTL_SECONDS = 4.0
# Todo evento relevante (mensagem, mensagem de grupo, digitando, notificação,
# suspensão de conta) chama `realtime_registry.wake()` e interrompe a espera
# na hora — o polling deixou de ser o mecanismo principal de entrega, então
# este intervalo só serve de heartbeat de segurança (cobre bug de plumbing no
# wake() e o caso raro de conexão que perdeu o wake por timing). Sem infra de
# pub/sub entre réplicas (ver CLAUDE.md, "Estado em memória de processo
# único") — `wake()` só alcança conexões na mesma réplica.
WS_POLL_INTERVAL_SECONDS = 30.0

# Analytics (ver models/analytics.py, services/analytics.py)
# Lote de eventos que o cliente reporta de uma vez em POST /analytics/events.
ANALYTICS_MAX_EVENTS_PER_BATCH = 50
# Quantos itens aparecem em cada ranking (telas, cliques, buscas) no overview
# por padrão — o moderator pode pedir mais via `limit`, até ANALYTICS_MAX_TOP_N.
ANALYTICS_TOP_N = 10
ANALYTICS_MAX_TOP_N = 20
ANALYTICS_MAX_QUERY_LENGTH = 200
ANALYTICS_MAX_LABEL_LENGTH = 80
# Período do overview quando o moderator não passa date_from/date_to.
ANALYTICS_DEFAULT_RANGE_DAYS = 30

# Geocoding (ver core/geocoding/{here,nominatim}.py)
HERE_TIMEOUT_SECONDS = 6.0
NOMINATIM_TIMEOUT_SECONDS = 8.0
# Overpass costuma ser mais lento; damos uma folga maior no timeout.
OVERPASS_TIMEOUT_SECONDS = 25.0
# Respiro antes de tentar de novo quando o Overpass responde 429 (rate limit)
# — ver core/geocoding/nominatim.py::_query_overpass.
OVERPASS_RATE_LIMIT_BACKOFF_SECONDS = 1.5

# Respostas HTTP abaixo disso não são comprimidas (GZipMiddleware, main.py).
GZIP_MIN_SIZE_BYTES = 1024

# Bairros (ver core/geocoding/boundaries.py, services/neighborhood.py)
# Os limites de todos os bairros de uma cidade vêm numa consulta só ao
# Overpass, pesada (~40s no Rio) — roda em segundo plano e o resultado fica
# no `geo_cache` por muito tempo: fronteira de bairro quase nunca muda.
OVERPASS_BOUNDARIES_TIMEOUT_SECONDS = 120.0
OVERPASS_BOUNDARIES_RETRY_BACKOFF_SECONDS = 15.0
NEIGHBORHOOD_BOUNDARIES_TTL_DAYS = 120
# Cidade sem bairros mapeados no OSM (resposta vazia, não falha): tenta de
# novo de vez em quando, caso alguém mapeie.
NEIGHBORHOOD_BOUNDARIES_EMPTY_TTL_DAYS = 7
# Depois de uma falha do Overpass, não tenta de novo pra mesma cidade antes
# disso — sem isso, cada tela aberta dispararia outra consulta de 40s.
NEIGHBORHOOD_BOUNDARIES_RETRY_AFTER_SECONDS = 10 * 60
# Tolerância do Douglas-Peucker (graus, ~13m): corta o payload do Rio de ~5MB
# pra algumas centenas de KB sem diferença visível no zoom de cidade/bairro.
NEIGHBORHOOD_BOUNDARY_SIMPLIFY_DEGREES = 0.00012
# Passadas de Chaikin (corte de cantos) depois do Douglas-Peucker: arredonda
# as quinas em zigue-zague. Cada passada dobra os pontos — 2 já fica liso.
NEIGHBORHOOD_BOUNDARY_SMOOTH_ITERATIONS = 2
# Fila única de buscas no Overpass (services/neighborhood.py): uma cidade por
# vez, com um respiro entre consultas — várias cidades no recorte do mapa
# nunca viram uma rajada de consultas pesadas em paralelo.
NEIGHBORHOOD_BOUNDARIES_MIN_INTERVAL_SECONDS = 5.0
# Cidades esperando na fila; passou disso, as pedidas há mais tempo saem (o
# usuário já foi embora delas — se voltar, entram de novo).
NEIGHBORHOOD_BOUNDARIES_QUEUE_MAX = 12
# Cidades por pedido de /neighborhoods/boundaries?codes= (o app pede as do
# recorte, mais perto do centro primeiro).
NEIGHBORHOOD_BOUNDARIES_MAX_CITIES_PER_REQUEST = 6
# Bairros do OSM só valem se cobrem a sede do município (ver
# services/neighborhood.py::_covers_city); sem ponto de sede conhecido, se
# cobrem ao menos esta fração da área dele. Senão, ficam os distritos do IBGE.
NEIGHBORHOOD_BOUNDARIES_MIN_COVERAGE = 0.5
# Busca do painel de bairros (GET /neighborhoods/search): mínimo de letras,
# quantos resultados volta e quantos candidatos lê de cada tabela antes de
# ordenar (por qualidade do casamento, tipo e distância do centro do mapa).
NEIGHBORHOOD_SEARCH_MIN_CHARS = 2
NEIGHBORHOOD_SEARCH_LIMIT = 25
NEIGHBORHOOD_SEARCH_CANDIDATES = 300
# Municípios (malha do IBGE, models/municipality.py) devolvidos por recorte do
# mapa — os mais perto do centro primeiro. Só a nossa tabela, sem provedor.
MUNICIPALITIES_MAX_PER_VIEW = 700
# A partir deste zoom os contornos vêm na qualidade "intermediária" do IBGE
# (~100 pontos por município); abaixo, na "mínima" (~25) — é o zoom de estado.
MUNICIPALITIES_DETAIL_ZOOM = 8.5
# Download da malha (python -m app.import_municipalities) — ~12MB.
IBGE_DOWNLOAD_TIMEOUT_SECONDS = 180.0
# A API do IBGE falha de vez em quando (5xx): tentativas e espera crescente entre elas.
IBGE_DOWNLOAD_ATTEMPTS = 4
IBGE_DOWNLOAD_RETRY_SECONDS = 5.0
# Distritos (python -m app.import_districts): o arquivo do Censo vem em
# resolução total (~21 milhões de pontos, 226MB). Tolerância da simplificação
# (graus, ~33m) — some no zoom de cidade e deixa a tabela em dezenas de MB.
DISTRICTS_SIMPLIFY_DEGREES = 0.0003
IBGE_DISTRICTS_DOWNLOAD_TIMEOUT_SECONDS = 1800.0
# Versão do formato/processamento dos polígonos no cache — mudar a geometria
# (ex.: suavização) exige subir isto, senão o cache antigo vale por meses.
NEIGHBORHOOD_BOUNDARIES_CACHE_VERSION = 2
# "Agora" do painel de bairros: conta quem teve a localização atualizada
# (User.current_neighborhood_at, gravado em /geo/presence) há no máximo isto
# E caiu naquele bairro. Como só existe a última localização de cada um,
# quem atualizou em outro lugar depois já não conta aqui.
NEIGHBORHOOD_PRESENCE_WINDOW_MINUTES = 60
# Presença resolvida pelos polígonos já cacheados (services/neighborhood.py::
# locate_neighborhood): os bairros de cada cidade ficam decodificados em
# memória por isto, em vez de reler ~1MB de JSON do geo_cache a cada presença.
NEIGHBORHOOD_LOCATE_CACHE_SECONDS = 600
# Janela do "posts recentes".
NEIGHBORHOOD_RECENT_POSTS_DAYS = 7
# Agenda do bairro (calendário em colunas, um dia por coluna): por dia cabem
# os NEIGHBORHOOD_AGENDA_PER_DAY eventos mais "quentes" (ver
# services/neighborhood.py::_event_score), dentro dos próximos
# NEIGHBORHOOD_AGENDA_HORIZON_DAYS, escolhidos entre quantos candidatos.
NEIGHBORHOOD_AGENDA_PER_DAY = 3
NEIGHBORHOOD_AGENDA_HORIZON_DAYS = 60
NEIGHBORHOOD_AGENDA_CANDIDATES = 200
# Peso de cada interação na prioridade da agenda: confirmação de presença
# vale mais que curtida.
NEIGHBORHOOD_AGENDA_WEIGHTS = {"going": 3.0, "interested": 1.5, "comments": 1.0, "likes": 0.5, "shares": 1.0}

# Rate limiting (ver core/rate_limit.py) — escopo → (máx. de requisições,
# janela em segundos). Por conta quando logado, por IP quando não (ou quando a
# rota pede `per_ip`). Folgado de propósito: é pra frear abuso/robô, não uso
# normal — um vizinho conversando ou comentando rápido não deve esbarrar nisso.
RATE_LIMITS: dict[str, tuple[int, int]] = {
    "auth.login": (10, 5 * 60),
    "auth.signup": (5, 60 * 60),
    "auth.email": (5, 60 * 60),  # reenvio de código, esqueci a senha
    "posts.create": (10, 10 * 60),
    "comments.create": (30, 5 * 60),
    "messages.send": (60, 60),
    "reactions": (120, 60),  # curtir/repostar (post e comentário)
    "reports.create": (10, 60 * 60),
    "support.create": (5, 60 * 60),
    "search": (60, 60),
    # Protege a cota do Nominatim/Overpass/HERE. Em /geo/resolve só conta
    # cache miss (ver rate_limit_on_demand) — pan no mapa que cai em ponto já
    # resolvido não gasta nada.
    "geo": (120, 60),
    "uploads": (30, 10 * 60),
    "ads.checkout": (10, 60 * 60),
}

# Anúncios (ver models/ad.py, services/ad.py, services/ad_pricing.py)
# Validação de tráfego (ver services/ad.py::track_click/track_impression):
# a mesma origem (viewer_id ou IP) vendo a mesma campanha no mesmo formato
# dentro desta janela conta 1 impressão só (rolar pra cima e pra baixo não
# infla o número)...
AD_IMPRESSION_DEDUP_SECONDS = 60
# ...e clicando de novo na mesma campanha dentro desta, 1 clique só.
AD_CLICK_DEDUP_SECONDS = 10 * 60
# Acima disso, cliques da mesma rede (IP) em qualquer anúncio na última hora
# são tratados como robô/fraude e não contam como interação.
AD_CLICK_MAX_PER_IP_PER_HOUR = 30
# Loop de expiração de campanhas (ver main.py::_expire_campaigns_loop)
EXPIRE_CAMPAIGNS_INTERVAL_SECONDS = 30

# Máximo de parcelas oferecido no checkout (Asaas, ver core/payments.py) pra
# quem paga no cartão — o anunciante escolhe à vista ou em quantas parcelas
# quiser até esse teto, na própria tela do Asaas.
ADS_CHECKOUT_MAX_INSTALLMENTS = 12

# Desconto de pacote sobre o preço que a engine dinâmica cobraria pelos
# mesmos parâmetros (ver seed_ads_plans.py::_plan_price) — mesma taxa do combo
# post+mapa (POST_MAP_BUNDLE_DISCOUNT abaixo), reaproveitada aqui só por
# consistência de "número redondo já usado no sistema", não por acoplamento
# entre os dois. Recompensa quem compra o pacote pronto em vez de configurar
# do zero, na MESMA proporção pra todo plano — existe pra manter plano fixo e
# configurador dinâmico sempre consistentes entre si.
PLAN_DISCOUNT = 0.85

# Precificação de anúncios (ver services/ad_pricing.py::quote/format_base)
FORMAT_DAILY_RATE_CENTS = {
    "post": 350,  # card no feed — a superfície de maior atenção
    "map": 350,  # pin no mapa do bairro — o diferencial do Daqui
    "notification": 300,
    "search_poster": 300,
    "conversation": 250,  # aba Mensagens — a superfície menos acessada
}

# Combo "post + mapa": os dois juntos saem 15% mais baratos que a soma dos
# preços individuais (350 + 350 = 700 → 595/dia). O desconto incide SÓ sobre
# a parcela desses dois formatos — os demais escolhidos na mesma campanha
# continuam custando o preço cheio (ver `ad_pricing.py::format_base`).
POST_MAP_BUNDLE_DISCOUNT = 0.15

OBJECTIVE_MULTIPLIERS = {
    "reach": 0.9,
    "clicks": 1.0,
    "profile_visits": 1.05,
    "map_opens": 1.05,
    "instagram_opens": 1.1,
    "whatsapp_opens": 1.15,
    "website_opens": 1.15,
}

PEAK_HOURS = set(range(18, 23))  # 18h-22h

NEIGHBORHOOD_GROWTH_RATE = 0.15
CITY_GROWTH_RATE = 0.4

# CITYWIDE/CITIES/COUNTRY costumavam ser multiplicadores soltos (3.0/-/12.0)
# escolhidos à parte da fórmula de bairro. Isso subprecificava escopo largo:
# CITYWIDE=3.0 equivalia, na prática, a comprar só ~15 bairros um a um
# (1 + 0.15*14) — um desconto de volume que ninguém decidiu de propósito,
# porque nenhuma cidade coberta pelo Daqui tem só ~15 bairros ativos.
# Agora CITYWIDE ancora numa estimativa de quantos bairros ativos uma cidade
# coberta costuma ter, e CITIES/COUNTRY continuam crescendo a partir desse
# mesmo patamar — uma única curva, em vez de 3 números desconexos.
#
# São estimativas, não medições: a engine não enxerga a contagem real de
# bairros ativos por cidade (só recebe o nome via query param). Recalibrar
# com dado real assim que houver telemetria de bairros ativos por cidade
# coberta.
CITYWIDE_EQUIVALENT_NEIGHBORHOODS = 25
COUNTRY_EQUIVALENT_CITIES = 20

# `special_dates`, quando preenchido, cobra um prêmio que escala com o quão
# concentrada fica a entrega (ver `ad_pricing.py::seasonality_multiplier`).
SPECIAL_DATES_MAX_PREMIUM = 0.3
SPECIAL_DATES_MIN_PREMIUM = 0.05

# Desconto por duração — interpolado linearmente entre estes pontos (ver
# `ad_pricing.py::duration_discount`), sem os degraus fixos de antes.
DURATION_DISCOUNT_ANCHORS = [
    (1, 1.0),
    (30, 0.95),
    (90, 0.85),
    (180, 0.78),
    (365, 0.7),
    (720, 0.6),
]


class Settings(BaseSettings):
    DATABASE_URL: str = "sqlite:///./daqui.db"
    SECRET_KEY: str = "troque-por-uma-chave-secreta-forte-em-producao"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 10080  # 7 dias
    ENVIRONMENT: str = "development"

    # E-mail transacional (código de verificação, link de redefinição de senha).
    # Em development, core/email.py não chama o Resend: só loga no console.
    RESEND_API_KEY: str = ""
    EMAIL_FROM: str = "Daqui <team.daqui@gmail.com>"
    # Usado para montar o link de redefinição de senha enviado por e-mail.
    # Sem default de propósito: um FRONTEND_URL errado silenciosamente aponta
    # o link do e-mail pro ambiente errado, então preferimos falhar ao subir
    # (ver .env/.env.example) a mandar e-mail com link quebrado em produção.
    FRONTEND_URL: str
    # URL do painel de moderação estático (moderator/index.html) — usada só
    # pro link de convite de conta de staff (services/staff.py). Diferente da
    # redefinição de senha comum (que abre o app, FRONTEND_URL acima): quem
    # aceita um convite ainda não tem conta no app pra fazer login nela, então
    # o fluxo inteiro (escolher usuário/senha) roda no próprio painel — mesmo
    # motivo do ADS_ADMIN_URL no ads-backend. Sem default pelo mesmo espírito.
    MODERATOR_URL: str

    # Push notification (Expo Push Service). Opcional: só necessário se o
    # projeto Expo tiver "enhanced push security" habilitado.
    EXPO_ACCESS_TOKEN: str = ""

    # HERE Geocoding & Search API (opcional). Sem chave, core/geocoding/router.py
    # nunca escalona pro HERE — roda 100% Nominatim (grátis), só perdendo a
    # interpolação de número exato no autocomplete (/geo/search) e a
    # resiliência extra do reverse geocode (/geo/resolve, quando o Nominatim
    # falha ou não resolve bairro nenhum). Cadastro: developer.here.com. O
    # tamanho do free tier específico pra Geocoding & Search não está
    # confirmado por documentação — checar na conta antes de depender em
    # produção.
    HERE_API_KEY: str = ""

    # Client ID OAuth do Google Cloud Console (tipo "Aplicativo da Web").
    # Único audience aceito em /auth/google — inclusive nos ID tokens emitidos
    # nativamente (iOS/Android configuram GoogleSignin com este mesmo valor
    # como webClientId de propósito, pra sair só uma audience pro backend
    # validar). Vazio = /auth/google responde 501 (ver core/google_oauth.py).
    GOOGLE_WEB_CLIENT_ID: str = ""

    # Uploads de mídia — Cloudflare R2 (ver core/uploads.py). Opcional: sem
    # R2_BUCKET_NAME, uploads caem pro disco local (UPLOAD_DIR), servido em
    # /uploads — só serve pra dev local, não é confiável em produção (disco
    # efêmero na maioria dos PaaS, sem redundância numa VPS única).
    # R2_ACCOUNT_ID monta o endpoint (https://<id>.r2.cloudflarestorage.com);
    # R2_PUBLIC_URL é o domínio público do bucket (r2.dev ou domínio custom
    # conectado) usado pra montar a URL devolvida pro cliente.
    R2_ACCOUNT_ID: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_BUCKET_NAME: str = ""
    R2_PUBLIC_URL: str = ""
    # Bucket SEM acesso público, só para a mídia de conversas (DM e grupo),
    # entregue por link assinado (ver core/private_media.py). Obrigatório em
    # produção quando R2_BUCKET_NAME está configurado; sem ele, em dev, essa
    # mídia cai no disco em PRIVATE_UPLOAD_DIR.
    R2_PRIVATE_BUCKET_NAME: str = ""
    # URL pública da API (ex.: https://api.daqui.app), usada para montar os
    # links assinados de mídia. Vazio = usa o host da própria requisição.
    PUBLIC_API_URL: str = ""

    # Chave AES-256 (32 bytes em base64) que cifra o texto das mensagens no
    # banco (ver core/crypto.py). Gerar com
    # `python -c "import base64,os;print(base64.b64encode(os.urandom(32)).decode())"`.
    # Obrigatória em produção; em dev, vazia, deriva uma chave do SECRET_KEY.
    # Perder esta chave = perder o texto de todas as mensagens, guarde-a fora
    # do servidor também. Para trocar, mova a atual para
    # MESSAGE_ENCRYPTION_OLD_KEYS (separadas por vírgula, só leitura) e rode
    # `python -m app.reencrypt_messages`.
    MESSAGE_ENCRYPTION_KEY: str = ""
    MESSAGE_ENCRYPTION_OLD_KEYS: str = ""

    # Anúncios — Asaas Checkout (ver core/payments.py; PIX e cartão à vista ou
    # parcelado, escolhidos pelo próprio anunciante na tela do Asaas — ver
    # ADS_CHECKOUT_MAX_INSTALLMENTS acima). Opcional: sem chave, tanto o
    # checkout quanto a submissão de conteúdo de proposta manual levantam erro
    # do Asaas em vez de devolver checkout_url — use
    # POST /admin/ads/campaigns/{id}/mark-paid pra testar sem pagar de verdade.
    # Cadastro/chaves: asaas.com (produção) ou sandbox.asaas.com (testes,
    # chave começa com "$aact_hmlg_"). O ambiente é decidido por
    # ENVIRONMENT acima (production -> api.asaas.com, resto -> sandbox).
    ASAAS_API_KEY: str = ""
    # Token que você mesmo escolhe ao configurar o Webhook no dashboard do
    # Asaas (Configurações -> Integrações -> Webhooks) — Asaas ecoa esse valor
    # de volta no header `asaas-access-token` de toda notificação, e é assim
    # que verificamos que a chamada veio de fato de lá (não é assinatura
    # criptográfica como no Stripe, é comparação direta — ver
    # core/payments.py::verify_webhook).
    ASAAS_WEBHOOK_TOKEN: str = ""
    # Sem default de propósito (mesmo espírito do FRONTEND_URL acima): apontar
    # silenciosamente pra localhost em produção manda o anunciante de volta
    # pro lugar errado depois de pagar. Ver .env/.env.example.
    ADS_CHECKOUT_SUCCESS_URL: str
    ADS_CHECKOUT_CANCEL_URL: str

    ADS_ADMIN_EMAIL: str = "ads@daqui.com"
    ADS_ADMIN_PASSWORD: str = "senha123"

    # URL do painel de anúncios estático (ads-admin/index.html) — usada pro
    # link de convite de conta de staff e de redefinição de senha de AdAdmin
    # (mesmo motivo do MODERATOR_URL acima: quem recebe o link ainda não tem
    # onde logar exceto o próprio painel). Sem default pelo mesmo espírito.
    ADS_ADMIN_URL: str

    class Config:
        env_file = ".env"


settings = Settings()
