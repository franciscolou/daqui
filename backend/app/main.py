import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.core import crypto, private_media
from app.core.config import (
    EXPIRE_CAMPAIGNS_INTERVAL_SECONDS,
    GZIP_MIN_SIZE_BYTES,
    SEED_MEDIA_DIR,
    UPLOAD_DIR,
    settings,
)
from app.core.rate_limit import RateLimitExceeded, friendly_message
from app.daos import ad as ad_dao
from app.database import SessionLocal
from app.routers import (
    ad_admin_auth,
    ad_audit_log,
    ad_geo,
    ad_staff,
    ads,
    analytics,
    audit_log,
    auth,
    comments,
    event_types,
    geo,
    groups,
    legal,
    media,
    messages,
    moderation,
    neighborhoods,
    notifications,
    posts,
    push,
    reports,
    reviews,
    search,
    staff,
    support_tickets,
    trash,
    users,
    ws,
)
from app.services import trash as trash_service

logger = logging.getLogger(__name__)


async def _expire_ad_campaigns_loop() -> None:
    """Único "job" de expiração de campanhas de anúncio: roda em processo,
    sem depender de infra externa (scheduler/cron/lambda) — troca por
    EventBridge+Lambda (ou equivalente) chamando o mesmo
    `ad_dao.expire_due_campaigns` quando for pra produção (ver "Estado em
    memória de processo único" no CLAUDE.md)."""
    while True:
        db = SessionLocal()
        try:
            ad_dao.expire_due_campaigns(db)
        except Exception:
            logger.exception("Falha ao expirar campanhas de anúncio vencidas")
        finally:
            db.close()
        await asyncio.sleep(EXPIRE_CAMPAIGNS_INTERVAL_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Schema é responsabilidade do `alembic upgrade head` (rodado antes de
    # subir a API, ver dev.sh/deploy) — não mais criado/corrigido aqui no
    # boot, até por não ser seguro repetir em múltiplas réplicas.
    # Chave das mensagens e bucket privado: falha aqui, não na primeira conversa.
    crypto.ensure_configured()
    private_media.ensure_configured()
    # Garante a retenção mesmo que ninguém abra a tela da lixeira após o prazo.
    with SessionLocal() as db:
        trash_service.purge_expired_safely(db)

    task = asyncio.create_task(_expire_ad_campaigns_loop())
    yield
    task.cancel()


app = FastAPI(
    title="Daqui API",
    description="Backend da rede social de bairro Daqui",
    version="1.0.0",
    lifespan=lifespan,
)



@app.exception_handler(RateLimitExceeded)
async def _rate_limited(_request: Request, exc: RateLimitExceeded) -> JSONResponse:
    # `detail` continua sendo string (o app mostra direto em qualquer tela que
    # já exibe erro da API); `scope`/`retry_after` alimentam o aviso com
    # contagem regressiva (frontend/lib/rateLimit.ts).
    return JSONResponse(
        status_code=429,
        content={
            "detail": friendly_message(exc.scope, exc.retry_after),
            "scope": exc.scope,
            "retry_after": exc.retry_after,
        },
        headers={"Retry-After": str(exc.retry_after)},
    )


@app.middleware("http")
async def _remember_base_url(request: Request, call_next):
    # Host da requisição para os links assinados de mídia de conversas,
    # em development (ver core/private_media.py).
    private_media.request_base_url.set(str(request.base_url))
    return await call_next(request)


# Compressão das respostas grandes — os limites de bairro de uma cidade
# (GET /neighborhoods/boundaries) passam de 1MB de JSON e caem pra ~1/5.
app.add_middleware(GZipMiddleware, minimum_size=GZIP_MIN_SIZE_BYTES)

# App web e painéis vivem na mesma origem da API (BASE_URL, ver
# core/config.py), então em produção só ela precisa de CORS — o app nativo
# não passa por CORS. Em dev fica aberto: o Expo (8081) também pode ser
# aberto direto, fora do gateway.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if settings.ENVIRONMENT == "development" else [settings.app_url],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/v1")
app.include_router(posts.router, prefix="/api/v1")
app.include_router(posts.admin_router, prefix="/api/v1")
app.include_router(event_types.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
app.include_router(users.admin_router, prefix="/api/v1")
app.include_router(messages.router, prefix="/api/v1")
app.include_router(groups.router, prefix="/api/v1")
app.include_router(reviews.router, prefix="/api/v1")
app.include_router(reviews.admin_router, prefix="/api/v1")
app.include_router(reports.router, prefix="/api/v1")
app.include_router(reports.admin_router, prefix="/api/v1")
app.include_router(support_tickets.router, prefix="/api/v1")
app.include_router(support_tickets.admin_router, prefix="/api/v1")
app.include_router(notifications.router, prefix="/api/v1")
app.include_router(push.router, prefix="/api/v1")
app.include_router(comments.router, prefix="/api/v1")
app.include_router(comments.admin_router, prefix="/api/v1")
app.include_router(search.router, prefix="/api/v1")
app.include_router(geo.router, prefix="/api/v1")
app.include_router(neighborhoods.router, prefix="/api/v1")
app.include_router(ws.router, prefix="/api/v1")
app.include_router(analytics.router, prefix="/api/v1")
app.include_router(analytics.admin_router, prefix="/api/v1")
app.include_router(audit_log.admin_router, prefix="/api/v1")
app.include_router(staff.admin_router, prefix="/api/v1")
app.include_router(trash.admin_router, prefix="/api/v1")
app.include_router(legal.router, prefix="/api/v1")
app.include_router(legal.admin_router, prefix="/api/v1")
app.include_router(media.router, prefix="/api/v1")
app.include_router(moderation.admin_router, prefix="/api/v1")

# Anúncios — público (app Daqui) e painel do time interno (/ads no app,
# frontend/panels/ads),
# prefixos "/ads-admin/*" pra não colidir com auth/staff/audit-logs acima
# (AdAdmin é um ator separado de User, ver core/deps.py).
app.include_router(ads.router, prefix="/api/v1")
app.include_router(ads.admin_router, prefix="/api/v1")
app.include_router(ad_admin_auth.router, prefix="/api/v1")
app.include_router(ad_staff.admin_router, prefix="/api/v1")
app.include_router(ad_audit_log.admin_router, prefix="/api/v1")
app.include_router(ad_geo.admin_router, prefix="/api/v1")

# Arquivos enviados (ex.: fotos de perfil) servidos em /uploads — só quando
# não há R2 configurado (ver core/uploads.py), senão a URL pública já aponta
# direto pro bucket.
if not settings.R2_BUCKET_NAME:
    app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

# Fotos dos seeds (app/seed_images.py): o loremflickr caiu e o Commons barra
# rajadas de miniaturas, então elas ficam no disco. Sob /api/v1 pra passar
# pelo gateway e pela URL de API do nativo; nunca fora de development.
if settings.ENVIRONMENT == "development":
    app.mount("/api/v1/seed-media", StaticFiles(directory=str(SEED_MEDIA_DIR)), name="seed-media")


@app.get("/")
def root():
    return {"service": "Daqui API", "version": "1.0.0", "status": "online"}


@app.get("/health")
def health():
    return {"status": "ok"}
