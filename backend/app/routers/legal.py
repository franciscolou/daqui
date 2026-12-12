from fastapi import APIRouter

from app.controllers import legal
from app.schemas.legal import LegalDocumentAdminOut, LegalDocumentOut

# Público: as telas de termos/privacidade abrem também deslogado (cadastro).
router = APIRouter(prefix="/legal", tags=["legal"])
router.get("/{kind}", response_model=LegalDocumentOut)(legal.get_document)

admin_router = APIRouter(prefix="/admin/legal", tags=["moderation"])
admin_router.get("/{kind}", response_model=LegalDocumentAdminOut)(legal.get_admin_document)
admin_router.put("/{kind}", response_model=LegalDocumentAdminOut)(legal.update_document)
