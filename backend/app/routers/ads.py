from fastapi import APIRouter

from app.controllers import ad
from app.core.rate_limit import rate_limit
from app.schemas.ad import (
    AdCommentOut,
    AdOut,
    AdPlanOut,
    AnalyticsOut,
    CampaignAdminOut,
    CheckoutResponse,
    CreativeOut,
    GlobalAnalyticsOut,
    MediaUploadOut,
    MyAdsExportTicketOut,
    MyCampaignOut,
    QuoteResponse,
)
from app.schemas.ad_settings import AdSettingsOut

# Público: site do anunciante (planos/quote/checkout) e telas do app Daqui
# (servir/clicar num anúncio ativo).
router = APIRouter(prefix="/ads", tags=["ads"])
router.get("/plans", response_model=list[AdPlanOut])(ad.list_plans)
router.post("/quote", response_model=QuoteResponse)(ad.quote)
router.post("/checkout", response_model=CheckoutResponse, dependencies=[rate_limit("ads.checkout", per_ip=True)])(ad.checkout)
router.post("/media", response_model=MediaUploadOut, status_code=201, dependencies=[rate_limit("uploads", per_ip=True)])(ad.upload_media)
router.post("/webhook/asaas")(ad.asaas_webhook)
router.get("/active/{format}", response_model=AdOut | None)(ad.get_active_ad)
# Rolagem infinita da Busca (mais de um anúncio, repetindo o pool elegível
# quando esgota) — rota estática "/list" depois do path param "format" não
# conflita com "/active/{format}" (segmentos diferentes).
router.get("/active/{format}/list", response_model=list[AdOut])(ad.get_active_ad_list)
# Painel do anunciante (link com token, ver /advertise/dashboard/[token].tsx) —
# rota estática ("my-campaign") declarada antes de "/{campaign_id}/click".
router.get("/my-campaign/{token}", response_model=MyCampaignOut)(ad.get_my_campaign)
router.patch("/my-campaign/{token}", response_model=MyCampaignOut)(ad.update_my_campaign)
# Exportação (CSV/PDF) do painel — ver services/ad_export.py.
router.get("/my-campaign/{token}/export")(ad.export_my_campaign)
# Anunciante preenche o conteúdo criativo de uma proposta manual ainda
# "awaiting_content" — ver services/ad.py::submit_my_campaign_content.
router.post(
    "/my-campaign/{token}/submit-content", response_model=CheckoutResponse
)(ad.submit_my_campaign_content)
# "Meus anúncios" na sidebar do app Daqui (usuário logado, escopado por
# e-mail) — dashboard comparativo entre as campanhas do próprio anunciante.
router.post(
    "/my-campaigns/export-ticket", response_model=MyAdsExportTicketOut
)(ad.create_my_campaigns_export_ticket)
router.get("/my-campaigns/export")(ad.export_my_campaigns)
router.get("/my-campaigns", response_model=GlobalAnalyticsOut)(
    ad.get_my_campaigns_analytics
)
# Posts de anúncios expirados vinculados a uma conta — perfil do app Daqui
# (ver app/user/[id].tsx e (tabs)/profile.tsx). Rota estática de 2 segmentos,
# não conflita com "/{campaign_id}" (1 segmento).
router.get("/linked-posts/{user_id}", response_model=list[AdOut])(
    ad.get_linked_posts
)
router.post("/{campaign_id}/click", status_code=204)(ad.track_click)
# Impressão de verdade (anúncio ficou visível na tela), disparada pelo
# cliente — ver `useAdImpression.ts` no frontend e nota em
# `services/ad.py::_campaign_to_ad_out`.
router.post("/{campaign_id}/impression", status_code=204)(ad.track_impression)
# Engajamento estilo post num anúncio (curtir/repostar/comentar) — ver
# tela app/ad/[id].tsx. Rotas dinâmicas "/{campaign_id}/..." coexistem com
# as estáticas acima sem conflito (segmentos diferentes).
router.get("/{campaign_id}", response_model=AdOut)(ad.get_ad_detail)
router.post(
    "/{campaign_id}/like", response_model=AdOut, dependencies=[rate_limit("reactions")]
)(ad.toggle_ad_like)
router.post(
    "/{campaign_id}/repost", response_model=AdOut, dependencies=[rate_limit("reactions")]
)(ad.toggle_ad_repost)
router.get("/{campaign_id}/comments", response_model=list[AdCommentOut])(
    ad.list_ad_comments
)
router.post(
    "/{campaign_id}/comments",
    response_model=AdCommentOut,
    status_code=201,
    dependencies=[rate_limit("comments.create")],
)(ad.create_ad_comment)
router.post(
    "/{campaign_id}/comments/{comment_id}/like",
    response_model=AdCommentOut,
    dependencies=[rate_limit("reactions")],
)(ad.toggle_ad_comment_like)
router.delete("/{campaign_id}/comments/{comment_id}", status_code=204)(
    ad.delete_ad_comment
)

# Painel de anúncios (/ads no app, frontend/panels/ads): gerido pelo time interno, autenticado via
# /ads-admin/auth/login (get_current_ad_admin) — conta AdAdmin própria, sem
# relação com o User/is_moderator do Daqui.
admin_router = APIRouter(prefix="/admin/ads", tags=["ads-admin"])
admin_router.get("/settings", response_model=AdSettingsOut)(ad.admin_get_settings)
admin_router.put("/settings", response_model=AdSettingsOut)(ad.admin_update_settings)
admin_router.get("/campaigns", response_model=list[CampaignAdminOut])(
    ad.admin_list_campaigns
)
admin_router.post(
    "/campaigns", response_model=CampaignAdminOut, status_code=201
)(ad.admin_create_manual_campaign)
admin_router.patch("/campaigns/{campaign_id}", response_model=CampaignAdminOut)(
    ad.admin_update_campaign
)
admin_router.post(
    "/campaigns/{campaign_id}/mark-paid", response_model=CampaignAdminOut
)(ad.admin_mark_campaign_paid)
admin_router.get("/campaigns/{campaign_id}/analytics", response_model=AnalyticsOut)(
    ad.admin_get_analytics
)
admin_router.get("/analytics", response_model=GlobalAnalyticsOut)(
    ad.admin_get_global_analytics
)
admin_router.get(
    "/campaigns/{campaign_id}/creatives", response_model=list[CreativeOut]
)(ad.admin_list_creatives)
admin_router.get("/plans", response_model=list[AdPlanOut])(ad.admin_list_plans)
admin_router.post("/plans", response_model=AdPlanOut, status_code=201)(
    ad.admin_create_plan
)
admin_router.patch("/plans/{plan_id}", response_model=AdPlanOut)(ad.admin_update_plan)
admin_router.delete("/plans/{plan_id}", status_code=204)(ad.admin_delete_plan)
