from datetime import datetime, timezone
from enum import StrEnum

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.config import TICKET_MAX_SUBJECT_LENGTH
from app.database import Base


class SupportTicketStatus(StrEnum):
    """Estados de um chamado de suporte."""

    PENDING = "pending"
    ANSWERED = "answered"


class SupportTicketCategory(StrEnum):
    """Dúvida comum ou recurso contra uma remoção/suspensão (seção 6 dos termos)."""

    GENERAL = "general"
    APPEAL = "appeal"


class AppealOutcome(StrEnum):
    """Resultado de um recurso, registrado pela moderação ao responder."""

    REVERSED = "reversed"
    UPHELD = "upheld"


class SupportTicket(Base):
    """Chamado aberto por um usuário quando Como usar/FAQ não resolveram sua dúvida.

    Fica visível para a moderação (app de moderação) e, depois de respondido,
    a resposta aparece para o próprio usuário em "Meus chamados".
    """

    __tablename__ = "support_tickets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    subject: Mapped[str] = mapped_column(
        String(TICKET_MAX_SUBJECT_LENGTH), nullable=False
    )
    message: Mapped[str] = mapped_column(Text, nullable=False)
    # Até MAX_ATTACHMENTS (ver core/config.py) imagens/vídeos anexados
    # pelo usuário: [{"url": ..., "type": "image"|"video"}, ...].
    attachments: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    category: Mapped[SupportTicketCategory] = mapped_column(
        String(20), default=SupportTicketCategory.GENERAL, server_default="general", index=True
    )
    # Só em recurso respondido (alimenta o relatório de transparência).
    appeal_outcome: Mapped[AppealOutcome | None] = mapped_column(String(20), nullable=True)
    status: Mapped[SupportTicketStatus] = mapped_column(
        String(20), default=SupportTicketStatus.PENDING, index=True
    )
    response: Mapped[str | None] = mapped_column(Text, nullable=True)
    responded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True
    )

    user: Mapped["User"] = relationship("User", foreign_keys=[user_id])  # noqa: F821
