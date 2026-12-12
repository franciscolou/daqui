from datetime import datetime, timezone
from enum import StrEnum
from typing import Optional

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class NotificationType(StrEnum):
    """Tipos de notificação ("novidade")."""

    LIKE_POST = "like_post"
    COMMENT = "comment"
    # Disparada no signup (ver services/auth.py::_send_welcome_notification).
    WELCOME = "welcome"
    # Avisos de moderação: post/comentário do usuário removido pela moderação.
    POST_REMOVED = "post_removed"
    COMMENT_REMOVED = "comment_removed"
    # Avisos de moderação: post/comentário do usuário restaurado da lixeira.
    POST_RESTORED = "post_restored"
    COMMENT_RESTORED = "comment_restored"
    # Menção: alguém citou @usuario num post ou comentário.
    MENTION = "mention"
    # Aviso do bairro: post novo em categoria "aviso"/"segurança" no seu bairro.
    NEIGHBORHOOD_ALERT = "neighborhood_alert"


MODERATION_NOTICE_TYPES = (NotificationType.POST_REMOVED, NotificationType.COMMENT_REMOVED)
# Todos os avisos de moderação (remoção e restauração). Sobrevivem à
# eliminação do conteúdo, só perdendo a cópia dele (daos/post.py::clear_references).
MODERATION_NOTIFICATION_TYPES = MODERATION_NOTICE_TYPES + (
    NotificationType.POST_RESTORED,
    NotificationType.COMMENT_RESTORED,
)


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    type: Mapped[NotificationType] = mapped_column(String(30), nullable=False)
    content: Mapped[str] = mapped_column(String(500), nullable=False)
    # Trecho variável da notificação (texto do post ou do comentário)
    target_text: Mapped[str | None] = mapped_column(String(300), nullable=True)
    post_id: Mapped[int | None] = mapped_column(ForeignKey("posts.id"), nullable=True)
    # Cópia do conteúdo removido (post/comentário já não existe mais no banco) —
    # permite ao usuário ver "o que era" o post/comentário removido pela moderação.
    snapshot: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # Mesclagem estilo Instagram: quando mais de N pessoas curtem o mesmo post,
    # as notificações individuais viram uma só, com o segundo curtidor mais
    # recente em extra_actor_id e o total de curtidores em group_count (o
    # frontend usa os dois pra montar "fulano, ciclano e outras X pessoas
    # curtiram seu post"). None em ambos = notificação normal (1 só ator).
    extra_actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    group_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    actor: Mapped[Optional["User"]] = relationship("User", foreign_keys=[actor_id])  # noqa: F821
    extra_actor: Mapped[Optional["User"]] = relationship("User", foreign_keys=[extra_actor_id])  # noqa: F821
    # Só leitura (sem back_populates) — usada pelas properties abaixo pra
    # montar o link `/post/{username}/status/{public_id}` do post alvo sem
    # expor o `post_id` sequencial em NotificationOut.
    post: Mapped[Optional["Post"]] = relationship("Post", foreign_keys=[post_id])  # noqa: F821

    @property
    def post_public_id(self) -> str | None:
        return self.post.public_id if self.post else None

    @property
    def post_author_username(self) -> str | None:
        return self.post.author.username if self.post else None
