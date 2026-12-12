from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.models.moderation import ModerationOrigin, ModerationReason
from app.schemas.user import UserPublic


class TrashItemOut(BaseModel):
    id: int
    type: Literal["post", "comment"]
    content: str
    title: str | None = None
    created_at: datetime
    deleted_at: datetime
    expires_at: datetime
    author: UserPublic
    deleted_by: UserPublic
    # Registro da remoção (models/moderation.py). Ausente só em item removido
    # antes de existir o registro e sem migração.
    action_id: int | None = None
    reason: ModerationReason | None = None
    origin: ModerationOrigin | None = None
    legal_request_id: int | None = None
    legal_hold: bool = False

