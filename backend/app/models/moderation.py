from datetime import date, datetime, timezone
from enum import StrEnum

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class ModerationContentType(StrEnum):
    POST = "post"
    COMMENT = "comment"


class ModerationReason(StrEnum):
    """Motivos padronizados de remoção (espelham a seção 5 dos termos de uso)."""

    ILLEGAL = "illegal"
    HATE = "hate"
    HARASSMENT = "harassment"
    SCAM = "scam"
    SPAM = "spam"
    PRIVACY = "privacy"
    IMPERSONATION = "impersonation"
    MALWARE = "malware"
    WRONG_CATEGORY = "wrong_category"
    OTHER = "other"


class ModerationOrigin(StrEnum):
    """O que levou à remoção."""

    REPORT = "report"
    PROACTIVE = "proactive"
    COURT_ORDER = "court_order"
    EXTRAJUDICIAL_NOTICE = "extrajudicial_notice"


class LegalRequestKind(StrEnum):
    COURT_ORDER = "court_order"
    EXTRAJUDICIAL_NOTICE = "extrajudicial_notice"


class LegalRequestSubject(StrEnum):
    """O que a ordem ou notificação pede."""

    REMOVAL = "removal"
    DATA_DISCLOSURE = "data_disclosure"
    PRESERVATION = "preservation"
    OTHER = "other"


class LegalRequestStatus(StrEnum):
    PENDING = "pending"
    COMPLIED = "complied"
    PARTIALLY_COMPLIED = "partially_complied"
    CONTESTED = "contested"
    REJECTED = "rejected"


class LegalRequest(Base):
    """Ordem judicial ou notificação extrajudicial recebida pelo Daqui.

    Alimenta o relatório anual de transparência (ver services/transparency.py)
    e pode ser a origem de uma remoção (ModerationAction.legal_request_id).
    """

    __tablename__ = "legal_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    kind: Mapped[LegalRequestKind] = mapped_column(String(30), nullable=False, index=True)
    subject: Mapped[LegalRequestSubject] = mapped_column(String(30), nullable=False)
    status: Mapped[LegalRequestStatus] = mapped_column(
        String(30), nullable=False, default=LegalRequestStatus.PENDING, index=True
    )
    # Quem enviou (vara/juízo, órgão, escritório ou pessoa) e o número do
    # processo ou protocolo, quando houver.
    issuer: Mapped[str] = mapped_column(String(200), nullable=False)
    reference: Mapped[str] = mapped_column(String(120), default="")
    received_on: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    description: Mapped[str] = mapped_column(Text, default="")
    response: Mapped[str] = mapped_column(Text, default="")
    resolved_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    created_by: Mapped["User"] = relationship("User", foreign_keys=[created_by_id])  # noqa: F821


class ModerationAction(Base):
    """Registro permanente de uma remoção de conteúdo pela moderação.

    Guarda quem publicou, quem removeu, quando, por quê e por qual origem,
    mas nunca o conteúdo: o post ou comentário em si é eliminado depois de
    TRASH_RETENTION_DAYS (services/trash.py::purge_expired) e este registro
    fica, para o relatório de transparência, reincidência e recursos.
    `content_id` não tem FK de propósito, porque o conteúdo some.
    """

    __tablename__ = "moderation_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    content_type: Mapped[ModerationContentType] = mapped_column(String(20), nullable=False)
    content_id: Mapped[int] = mapped_column(Integer, nullable=False)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    moderator_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    reason: Mapped[ModerationReason] = mapped_column(String(30), nullable=False)
    origin: Mapped[ModerationOrigin] = mapped_column(String(30), nullable=False)
    legal_request_id: Mapped[int | None] = mapped_column(
        ForeignKey("legal_requests.id"), nullable=True, index=True
    )
    # Preservação por determinação legal ou judicial: suspende a eliminação
    # automática enquanto estiver ligada.
    legal_hold: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Aviso enviado ao autor; o texto copiado nele é apagado junto com o conteúdo.
    notification_id: Mapped[int | None] = mapped_column(
        ForeignKey("notifications.id", ondelete="SET NULL"), nullable=True
    )
    removed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True
    )
    restored_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    restored_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    purged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    author: Mapped["User"] = relationship("User", foreign_keys=[author_id])  # noqa: F821
    moderator: Mapped["User"] = relationship("User", foreign_keys=[moderator_id])  # noqa: F821
    legal_request: Mapped[LegalRequest | None] = relationship("LegalRequest")
    notice: Mapped["Notification | None"] = relationship("Notification")  # noqa: F821
