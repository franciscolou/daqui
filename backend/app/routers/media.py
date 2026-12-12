from fastapi import APIRouter

from app.controllers import media

# Mídia de conversas por link assinado (ver core/private_media.py). Público:
# a assinatura no link é a autorização.
router = APIRouter(prefix="/media", tags=["media"])
router.get("/{filename}", response_model=None)(media.get_private_media)
