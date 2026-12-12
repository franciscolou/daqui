from datetime import datetime, timezone
from enum import StrEnum
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class LegalDocumentKind(StrEnum):
    TERMS = "terms"
    PRIVACY = "privacy"


class LegalDocumentVersion(Base):
    """Uma versão dos termos de uso ou da política de privacidade, nos dois
    idiomas. Cada salvamento do Owner cria uma linha nova (nunca edita), então
    a tabela é também o histórico de quais textos já valeram e quando; a
    versão em vigor é a mais recente de cada documento. Sem nenhuma linha, vale
    o texto padrão de app/legal_defaults/ (ver services/legal.py).

    O texto usa uma marcação simples, interpretada pelo app (lib/legal.ts):
    linha começando com "## " é título de seção, com "- " é item de lista, e
    as demais são parágrafos (uma linha por parágrafo, separados por linha em
    branco). O que vem antes do primeiro título é a introdução.
    """

    __tablename__ = "legal_document_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    kind: Mapped[LegalDocumentKind] = mapped_column(String(20), nullable=False, index=True)
    content_pt: Mapped[str] = mapped_column(Text, nullable=False)
    content_en: Mapped[str] = mapped_column(Text, nullable=False)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    created_by: Mapped[Optional["User"]] = relationship("User")  # noqa: F821
