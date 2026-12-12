from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.core.config import LEGAL_DOCUMENT_MAX_LENGTH
from app.schemas.user import UserPublic


class LegalDocumentOut(BaseModel):
    """Um documento num idioma, como o app mostra."""

    kind: Literal["terms", "privacy"]
    lang: Literal["pt", "en"]
    content: str
    updated_at: datetime


class LegalDocumentAdminOut(BaseModel):
    """Os dois idiomas da versão em vigor, para o editor do painel."""

    kind: Literal["terms", "privacy"]
    content_pt: str
    content_en: str
    updated_at: datetime
    # Nulo enquanto vale o texto padrão (ninguém salvou ainda).
    updated_by: UserPublic | None = None


class LegalDocumentUpdate(BaseModel):
    content_pt: str = Field(max_length=LEGAL_DOCUMENT_MAX_LENGTH)
    content_en: str = Field(max_length=LEGAL_DOCUMENT_MAX_LENGTH)

    @field_validator("content_pt", "content_en")
    @classmethod
    def _normalize(cls, value: str) -> str:
        # Quebras do Windows viram \n e o fim fica com uma quebra só, pra o
        # diff do painel e o histórico não acusarem mudança que não existe.
        text = value.replace("\r\n", "\n").strip()
        if not text:
            raise ValueError("O texto não pode ficar vazio")
        return text + "\n"
