from fastapi import APIRouter

from app.controllers import moderation
from app.schemas.moderation import LegalRequestOut, ModerationActionOut
from app.schemas.transparency import TransparencyReport

# Registro de moderação, ordens judiciais/notificações extrajudiciais e
# relatório de transparência (ver services/moderation.py e transparency.py).
admin_router = APIRouter(prefix="/admin/moderation", tags=["moderation"])
admin_router.get("/legal-requests", response_model=list[LegalRequestOut])(moderation.list_legal_requests)
admin_router.post("/legal-requests", response_model=LegalRequestOut, status_code=201)(moderation.create_legal_request)
admin_router.put("/legal-requests/{request_id}", response_model=LegalRequestOut)(moderation.update_legal_request)
admin_router.put("/actions/{action_id}/legal-hold", response_model=ModerationActionOut)(moderation.set_legal_hold)
admin_router.get("/authors/{user_id}/actions", response_model=list[ModerationActionOut])(moderation.author_history)
admin_router.get("/transparency", response_model=TransparencyReport)(moderation.transparency_report)
