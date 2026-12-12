from datetime import date, datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.moderation import (
    LegalRequestKind,
    LegalRequestStatus,
    LegalRequestSubject,
    ModerationContentType,
    ModerationOrigin,
    ModerationReason,
)
from app.schemas.user import UserPublic

# Origens que exigem a ordem/notificação correspondente cadastrada.
LEGAL_ORIGINS = {
    ModerationOrigin.COURT_ORDER: LegalRequestKind.COURT_ORDER,
    ModerationOrigin.EXTRAJUDICIAL_NOTICE: LegalRequestKind.EXTRAJUDICIAL_NOTICE,
}


class ModerationRemoval(BaseModel):
    """Corpo da remoção de post/comentário pela moderação."""

    reason: ModerationReason
    origin: ModerationOrigin
    # Denúncia que levou à remoção: ela e as outras pendentes do mesmo
    # conteúdo viram "revisadas".
    report_id: int | None = None
    legal_request_id: int | None = None
    legal_hold: bool = False

    @model_validator(mode="after")
    def check_origin(self) -> "ModerationRemoval":
        if self.origin in LEGAL_ORIGINS and self.legal_request_id is None:
            raise ValueError("Informe a ordem judicial ou notificação que motivou a remoção")
        if self.origin not in LEGAL_ORIGINS:
            self.legal_request_id = None
        return self


class ModerationActionOut(BaseModel):
    id: int
    content_type: ModerationContentType
    content_id: int
    author: UserPublic
    moderator: UserPublic
    reason: ModerationReason
    origin: ModerationOrigin
    legal_request_id: int | None = None
    legal_hold: bool
    removed_at: datetime
    restored_at: datetime | None = None
    purged_at: datetime | None = None

    model_config = {"from_attributes": True}


class LegalHoldUpdate(BaseModel):
    legal_hold: bool


class LegalRequestBase(BaseModel):
    kind: LegalRequestKind
    subject: LegalRequestSubject
    status: LegalRequestStatus = LegalRequestStatus.PENDING
    issuer: str = Field(min_length=1, max_length=200)
    reference: str = Field(default="", max_length=120)
    received_on: date
    description: str = Field(default="", max_length=10_000)
    response: str = Field(default="", max_length=10_000)
    resolved_on: date | None = None

    @field_validator("issuer", "reference", "description", "response")
    @classmethod
    def strip(cls, v: str) -> str:
        return v.strip()


class LegalRequestCreate(LegalRequestBase):
    pass


class LegalRequestUpdate(LegalRequestBase):
    pass


class LegalRequestOut(LegalRequestBase):
    id: int
    created_by: UserPublic
    created_at: datetime
    updated_at: datetime
    # Remoções feitas por causa desta solicitação.
    removals: int = 0

    model_config = {"from_attributes": True}
