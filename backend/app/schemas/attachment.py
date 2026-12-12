from datetime import datetime

from pydantic import BaseModel

from app.core.private_media import MediaUrlIn, MediaUrlOut
from app.core.uploads import MediaType


class AttachmentItem(BaseModel):
    url: str
    type: MediaType


class AttachmentIn(AttachmentItem):
    """Mídia anexada a uma mensagem (DM ou grupo) vinda do app: o link
    assinado vira a referência privada gravada no banco (core/private_media.py)."""

    url: MediaUrlIn


class AttachmentOut(AttachmentItem):
    """Mídia de mensagem na resposta: a referência privada vira link assinado."""

    url: MediaUrlOut


class MediaGalleryItem(BaseModel):
    """Item da galeria de mídia compartilhada numa conversa (DM ou grupo) —
    ver services/message.py::list_media e services/group.py::list_media."""

    id: int
    url: MediaUrlOut
    type: MediaType
    created_at: datetime
