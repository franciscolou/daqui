from datetime import datetime, timezone

from fastapi import (
    Body,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from jose import JWTError
from sqlalchemy.orm import Session

from app.core.deps import (
    get_current_ad_admin,
    get_current_ads_owner,
    get_current_user,
    get_db,
    get_optional_user,
)
from app.core.security import create_my_ads_export_ticket, decode_my_ads_export_ticket
from app.core.traffic import client_ip, ip_hash
from app.models.ad import AdCampaignStatus, AdFormat
from app.models.ad_admin import AdAdmin
from app.models.user import User
from app.schemas.ad import (
    AdCommentIn,
    AdCommentOut,
    AdEngagementIn,
    AdOut,
    AdPlanCreate,
    AdPlanOut,
    AdPlanUpdate,
    AnalyticsOut,
    CampaignAdminOut,
    CampaignContentSubmit,
    CampaignUpdate,
    CheckoutRequest,
    CheckoutResponse,
    ClickIn,
    CreativeOut,
    GlobalAnalyticsOut,
    ImpressionIn,
    ManualCampaignCreate,
    MediaUploadOut,
    MyAdsExportTicketOut,
    MyCampaignOut,
    MyCampaignUpdate,
    QuoteRequest,
    QuoteResponse,
)
from app.schemas.ad_settings import AdSettingsOut, AdSettingsUpdate
from app.services import ad as ad_service
from app.services import ad_export
from app.services.ad_export import ExportFormat


def _parse_ids(raw: str | None) -> list[int]:
    if not raw:
        return []
    return [int(x) for x in raw.split(",") if x.strip().isdigit()]


def _parse_csv(raw: str | None) -> list[str]:
    if not raw:
        return []
    return [x.strip() for x in raw.split(",") if x.strip()]


# ── Público (site do anunciante e telas do app Daqui) ──────────────────
def list_plans(db: Session = Depends(get_db)) -> list[AdPlanOut]:
    return ad_service.list_public_plans(db)


def quote(payload: QuoteRequest, db: Session = Depends(get_db)) -> QuoteResponse:
    return ad_service.quote(db, payload)


def checkout(
    payload: CheckoutRequest, db: Session = Depends(get_db)
) -> CheckoutResponse:
    return ad_service.checkout(db, payload)


def upload_media(request: Request, file: UploadFile = File(...)) -> MediaUploadOut:
    # Público (mesmo contexto sem login do checkout self-service) — o time de
    # anúncios também usa este endpoint ao inserir uma campanha manual.
    return ad_service.upload_media(str(request.base_url), file)


async def asaas_webhook(request: Request, db: Session = Depends(get_db)) -> dict:
    payload = await request.body()
    token = request.headers.get("asaas-access-token", "")
    ad_service.handle_asaas_webhook(db, payload, token)
    return {"received": True}


def get_active_ad(
    format: AdFormat,
    neighborhood: str | None = Query(None),
    city: str | None = Query(None),
    nearby_neighborhoods: str | None = Query(None),
    lat: float | None = Query(None),
    lng: float | None = Query(None),
    view_mode: str | None = Query(None),
    category: str | None = Query(None),
    engagement: str | None = Query(None),
    recency: str | None = Query(None),
    viewer_id: str | None = Query(None),
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> AdOut | None:
    ctx = {
        "neighborhood": neighborhood,
        "city": city,
        "nearby_neighborhoods": _parse_csv(nearby_neighborhoods),
        "lat": lat,
        "lng": lng,
        "view_mode": view_mode,
        "category": category,
        "engagement": engagement,
        "recency": recency,
        "viewer_id": viewer_id,
        # Só personaliza (curti/repostei); vem do token, nunca da query.
        "user_id": viewer.id if viewer else None,
    }
    return ad_service.get_active_ad(db, format, ctx)


def get_active_ad_list(
    format: AdFormat,
    neighborhood: str | None = Query(None),
    city: str | None = Query(None),
    nearby_neighborhoods: str | None = Query(None),
    lat: float | None = Query(None),
    lng: float | None = Query(None),
    view_mode: str | None = Query(None),
    category: str | None = Query(None),
    engagement: str | None = Query(None),
    recency: str | None = Query(None),
    viewer_id: str | None = Query(None),
    viewer: User | None = Depends(get_optional_user),
    exclude_ids: str | None = Query(None),
    # Default (3) e teto (10) pensados pra rolagem infinita da Busca; o mapa
    # busca um pool bem maior de uma vez (format=map, filtra por bounding box
    # no cliente depois — ver (tabs)/map.tsx), daí o teto mais alto.
    limit: int = Query(3, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[AdOut]:
    ctx = {
        "neighborhood": neighborhood,
        "city": city,
        "nearby_neighborhoods": _parse_csv(nearby_neighborhoods),
        "lat": lat,
        "lng": lng,
        "view_mode": view_mode,
        "category": category,
        "engagement": engagement,
        "recency": recency,
        "viewer_id": viewer_id,
        # Só personaliza (curti/repostei); vem do token, nunca da query.
        "user_id": viewer.id if viewer else None,
    }
    return ad_service.get_active_ad_list(db, format, ctx, _parse_ids(exclude_ids), limit)


def get_linked_posts(
    user_id: int,
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> list[AdOut]:
    # Público — usado pelo perfil do app Daqui pra mesclar posts de anúncios
    # expirados vinculados a esta conta (ver services::get_linked_posts_for_user).
    return ad_service.get_linked_posts_for_user(db, user_id, viewer.id if viewer else None)


def _traffic_origin(request: Request) -> ad_service.TrafficOrigin:
    return ad_service.TrafficOrigin(
        ip_hash=ip_hash(client_ip(request)),
        user_agent=request.headers.get("user-agent"),
    )


def track_click(
    campaign_id: int,
    request: Request,
    payload: ClickIn | None = Body(None),
    db: Session = Depends(get_db),
) -> None:
    ad_service.track_click(db, campaign_id, payload, _traffic_origin(request))


def track_impression(
    campaign_id: int,
    request: Request,
    payload: ImpressionIn | None = Body(None),
    db: Session = Depends(get_db),
) -> None:
    ad_service.track_impression(db, campaign_id, payload, _traffic_origin(request))


def get_ad_detail(
    campaign_id: int,
    creative_id: int | None = Query(None),
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> AdOut:
    return ad_service.get_ad_detail(db, campaign_id, creative_id, viewer.id if viewer else None)


# Engajamento (curtir/repostar/comentar): quem age é SEMPRE o dono do token —
# antes o cliente mandava `user_id` no corpo e dava pra agir como qualquer um.
def toggle_ad_like(
    campaign_id: int,
    payload: AdEngagementIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AdOut:
    return ad_service.toggle_ad_like(db, campaign_id, payload, user.id)


def toggle_ad_repost(
    campaign_id: int,
    payload: AdEngagementIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AdOut:
    return ad_service.toggle_ad_repost(db, campaign_id, payload, user.id)


def list_ad_comments(
    campaign_id: int,
    parent_id: int | None = Query(None),
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> list[AdCommentOut]:
    return ad_service.list_ad_comments(db, campaign_id, viewer.id if viewer else None, parent_id)


def create_ad_comment(
    campaign_id: int,
    payload: AdCommentIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AdCommentOut:
    return ad_service.create_ad_comment(db, campaign_id, payload, user.id)


def toggle_ad_comment_like(
    campaign_id: int,
    comment_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AdCommentOut:
    return ad_service.toggle_ad_comment_like(db, campaign_id, comment_id, user.id)


def delete_ad_comment(
    campaign_id: int,
    comment_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    ad_service.delete_ad_comment(db, campaign_id, comment_id, user.id)


def get_my_campaign(
    token: str,
    group_by: str = Query("weekday"),
    db: Session = Depends(get_db),
) -> MyCampaignOut:
    # Público — o token (não uma sessão de admin) é a própria autorização,
    # ver `/advertise/dashboard/[token].tsx` no frontend.
    return ad_service.get_my_campaign(db, token, group_by)


def export_my_campaign(
    token: str,
    format: ExportFormat = Query(ExportFormat.CSV),
    group_by: str = Query("weekday"),
    db: Session = Depends(get_db),
) -> Response:
    # Público, mesma autorização por token do painel da campanha.
    content, media_type, filename = ad_export.export_campaign(
        ad_service.get_my_campaign(db, token, group_by), format
    )
    return _download(content, media_type, filename)


def update_my_campaign(
    token: str,
    payload: MyCampaignUpdate,
    db: Session = Depends(get_db),
) -> MyCampaignOut:
    # Público, mesma autorização por token — edição de conteúdo pelo próprio
    # anunciante (ver services::update_my_campaign sobre o que é editável).
    return ad_service.update_my_campaign(db, token, payload)


def submit_my_campaign_content(
    token: str,
    payload: CampaignContentSubmit,
    db: Session = Depends(get_db),
) -> CheckoutResponse:
    # Público, mesma autorização por token — preenchimento inicial do
    # conteúdo criativo de uma proposta manual (ver
    # services::submit_my_campaign_content).
    return ad_service.submit_my_campaign_content(db, token, payload)


def get_my_campaigns_analytics(
    campaign_ids: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GlobalAnalyticsOut:
    # Escopado pelo e-mail da conta logada — nunca por um e-mail vindo do
    # cliente: a resposta traz o access_token de cada campanha (ver services).
    return ad_service.get_my_campaigns_analytics(
        db,
        user.email,
        campaign_ids=_parse_ids(campaign_ids) if campaign_ids else None,
        date_from=_parse_date(date_from, end_of_day=False),
        date_to=_parse_date(date_to, end_of_day=True),
    )


def create_my_campaigns_export_ticket(
    user: User = Depends(get_current_user),
) -> MyAdsExportTicketOut:
    return MyAdsExportTicketOut(ticket=create_my_ads_export_ticket(user.id))


def export_my_campaigns(
    ticket: str = Query(...),
    format: ExportFormat = Query(ExportFormat.CSV),
    campaign_ids: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    db: Session = Depends(get_db),
) -> Response:
    # Aberto como link (sem header Authorization), então a identidade vem do
    # ticket curto de create_my_campaigns_export_ticket. Mesmo escopo de
    # `get_my_campaigns_analytics` — o arquivo é o que o dashboard mostra.
    try:
        user = db.get(User, int(decode_my_ads_export_ticket(ticket)))
    except (JWTError, ValueError):
        user = None
    if not user:
        raise HTTPException(status_code=401, detail="Link de exportação inválido ou expirado")
    analytics = ad_service.get_my_campaigns_analytics(
        db,
        user.email,
        campaign_ids=_parse_ids(campaign_ids) if campaign_ids else None,
        date_from=_parse_date(date_from, end_of_day=False),
        date_to=_parse_date(date_to, end_of_day=True),
    )
    content, media_type, filename = ad_export.export_campaigns(analytics, format)
    return _download(content, media_type, filename)


def _download(content: bytes, media_type: str, filename: str) -> Response:
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ── Admin de anúncios ───────────────────────────────────────────────────
def admin_get_settings(
    db: Session = Depends(get_db),
    _admin: AdAdmin = Depends(get_current_ads_owner),
) -> AdSettingsOut:
    return ad_service.admin_get_settings(db)


def admin_update_settings(
    payload: AdSettingsUpdate,
    db: Session = Depends(get_db),
    _admin: AdAdmin = Depends(get_current_ads_owner),
) -> AdSettingsOut:
    return ad_service.admin_update_settings(db, payload)


def admin_list_campaigns(
    status: AdCampaignStatus | None = Query(None),
    db: Session = Depends(get_db),
    _admin: AdAdmin = Depends(get_current_ad_admin),
) -> list[CampaignAdminOut]:
    return ad_service.admin_list_campaigns(db, status)


def admin_create_manual_campaign(
    payload: ManualCampaignCreate,
    db: Session = Depends(get_db),
    admin: AdAdmin = Depends(get_current_ad_admin),
) -> CampaignAdminOut:
    return ad_service.admin_create_manual_campaign(db, admin, payload)


def admin_mark_campaign_paid(
    campaign_id: int,
    db: Session = Depends(get_db),
    admin: AdAdmin = Depends(get_current_ad_admin),
) -> CampaignAdminOut:
    return ad_service.admin_mark_campaign_paid(db, admin, campaign_id)


def admin_update_campaign(
    campaign_id: int,
    payload: CampaignUpdate,
    db: Session = Depends(get_db),
    admin: AdAdmin = Depends(get_current_ad_admin),
) -> CampaignAdminOut:
    return ad_service.admin_update_campaign(db, campaign_id, admin, payload)


def admin_create_plan(
    payload: AdPlanCreate,
    db: Session = Depends(get_db),
    admin: AdAdmin = Depends(get_current_ad_admin),
) -> AdPlanOut:
    return ad_service.admin_create_plan(db, admin, payload)


def admin_list_plans(
    db: Session = Depends(get_db),
    _admin: AdAdmin = Depends(get_current_ad_admin),
) -> list[AdPlanOut]:
    return ad_service.admin_list_plans(db)


def admin_update_plan(
    plan_id: int,
    payload: AdPlanUpdate,
    db: Session = Depends(get_db),
    admin: AdAdmin = Depends(get_current_ad_admin),
) -> AdPlanOut:
    return ad_service.admin_update_plan(db, admin, plan_id, payload)


def admin_delete_plan(
    plan_id: int,
    db: Session = Depends(get_db),
    admin: AdAdmin = Depends(get_current_ad_admin),
) -> None:
    ad_service.admin_delete_plan(db, admin, plan_id)


def admin_list_creatives(
    campaign_id: int,
    db: Session = Depends(get_db),
    _admin: AdAdmin = Depends(get_current_ad_admin),
) -> list[CreativeOut]:
    return ad_service.admin_list_creatives(db, campaign_id)


def admin_get_analytics(
    campaign_id: int,
    group_by: str = Query("hour"),
    db: Session = Depends(get_db),
    _admin: AdAdmin = Depends(get_current_ad_admin),
) -> AnalyticsOut:
    return ad_service.admin_get_analytics(db, campaign_id, group_by)


def _parse_date(raw: str | None, *, end_of_day: bool) -> datetime | None:
    """SQLite/SQLAlchemy devolve os `DateTime(timezone=True)` já gravados
    como naive (ver `AdCampaign.paid_at`/`AdEvent.occurred_at`, sempre
    criados com `datetime.now(timezone.utc)` mas lidos sem tzinfo) — por
    isso o filtro também precisa ser naive, senão a comparação em Python
    (fora do SQL) explode com offset-naive vs offset-aware."""
    if not raw:
        return None
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    if end_of_day and len(raw) <= 10:  # só data (sem horário): cobre o dia inteiro
        dt = dt.replace(hour=23, minute=59, second=59, microsecond=999999)
    return dt


def admin_get_global_analytics(
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    advertiser: str | None = Query(None),
    status: AdCampaignStatus | None = Query(None),
    db: Session = Depends(get_db),
    _admin: AdAdmin = Depends(get_current_ad_admin),
) -> GlobalAnalyticsOut:
    return ad_service.admin_get_global_analytics(
        db,
        date_from=_parse_date(date_from, end_of_day=False),
        date_to=_parse_date(date_to, end_of_day=True),
        advertiser=advertiser,
        status=status,
    )
