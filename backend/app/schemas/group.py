from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field

from app.core.private_media import MediaUrlIn, MediaUrlOut
from app.core.uploads import MediaType
from app.models.group import GroupPrivacy, GroupRole
from app.schemas.attachment import AttachmentIn, AttachmentOut
from app.schemas.message import MessageReplyOut
from app.schemas.user import UserPublic


class GroupMemberOut(BaseModel):
    user: UserPublic
    role: GroupRole
    joined_at: datetime

    model_config = {"from_attributes": True}


class GroupJoinRequestOut(BaseModel):
    user: UserPublic
    created_at: datetime

    model_config = {"from_attributes": True}


class GroupOut(BaseModel):
    id: int
    # Identificador de URL (estilo Twitter, opaco) — ver models/group.py::public_id.
    public_id: str
    name: str
    description: str
    avatar_url: Optional[str]
    privacy: GroupPrivacy
    owner_id: int
    neighborhood: str
    members_count: int
    created_at: datetime
    # Papel do usuário logado no grupo (None se não for membro).
    my_role: Optional[GroupRole] = None
    # True se o usuário logado já tem uma solicitação de entrada pendente
    # (só relevante para privacy="request" e quando my_role é None).
    my_request_pending: Optional[bool] = None
    # Silenciamento de notificações — por usuário (ver models/mute.py).
    is_muted: bool = False
    muted_until: Optional[datetime] = None

    model_config = {"from_attributes": True}


class GroupDetailOut(GroupOut):
    members: list[GroupMemberOut] = []
    # Solicitações pendentes — só preenchido quando quem pede é admin/dono.
    join_requests: list[GroupJoinRequestOut] = []


class GroupConversationOut(BaseModel):
    group: GroupOut
    last_message: str
    last_message_at: datetime
    unread_count: int


class GroupCreate(BaseModel):
    name: str
    description: str = ""
    privacy: GroupPrivacy = GroupPrivacy.CLOSED
    avatar_url: Optional[str] = None
    member_ids: list[int] = []


class GroupUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    privacy: Optional[GroupPrivacy] = None
    avatar_url: Optional[str] = None


class GroupMemberAdd(BaseModel):
    user_id: int


class GroupAvatarUpdate(BaseModel):
    image: str  # data URL base64: "data:image/png;base64,...."


class GroupMessageCreate(BaseModel):
    content: str = ""
    # Foto ou vídeo anexado (opcional; ver services/group.py::upload_media).
    # Mensagem pode ser só mídia, sem texto.
    media_url: MediaUrlIn | None = None
    media_type: MediaType | None = None
    media: list[AttachmentIn] = Field(default_factory=list, max_length=10)
    reply_to_id: int | None = None


class GroupMessageOut(BaseModel):
    id: int
    content: str
    media_url: MediaUrlOut | None = None
    media_type: MediaType | None = None
    media: list[AttachmentOut] | None = None
    created_at: datetime
    sender: UserPublic
    reply_to: MessageReplyOut | None = None
    # Só nas mensagens de quem pediu: "sent" → "delivered" (chegou a todos
    # os outros membros) → "read" (todos leram). None nas dos outros.
    status: Literal["sent", "delivered", "read"] | None = None

    model_config = {"from_attributes": True}
