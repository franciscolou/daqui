from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.crypto import EncryptedText
from app.database import Base


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    receiver_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    # Cifrado em repouso (core/crypto.py); filtro SQL no conteúdo não funciona.
    content: Mapped[str] = mapped_column(EncryptedText, nullable=False, default="")
    # Foto ou vídeo anexado à mensagem (opcional; mensagem pode ser só mídia, sem texto).
    media_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    media_type: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)  # "image" | "video"
    media: Mapped[Optional[list[dict]]] = mapped_column(JSON, nullable=True)
    # Post encaminhado dentro da conversa (prévia estilo Twitter). Opcional.
    shared_post_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("posts.id"), nullable=True
    )
    # Comentário encaminhado dentro da conversa. Opcional.
    shared_comment_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("comments.id"), nullable=True
    )
    # Anúncio encaminhado dentro da conversa. Id de AdCampaign no ads-backend
    # — banco separado, zero cross-import, então opaco aqui e nunca validado
    # (mesmo tratamento que AdCreative.linked_user_id dá a um id de User
    # deste backend). O frontend resolve a prévia direto no ads-backend.
    shared_ad_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Mensagem respondida (marcada com duplo clique no app). Opcional.
    reply_to_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("messages.id"), nullable=True
    )
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    # Quando chegou num dispositivo do destinatário (websocket conectado ou
    # app abrindo a inbox/thread) — o "entregue" (✓✓ cinza) do remetente.
    # None = só enviada ao servidor. Ver daos/message.py::mark_delivered.
    delivered_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    sender: Mapped["User"] = relationship("User", foreign_keys=[sender_id], back_populates="sent_messages")  # noqa: F821
    shared_post: Mapped[Optional["Post"]] = relationship("Post", foreign_keys=[shared_post_id])  # noqa: F821
    shared_comment: Mapped[Optional["Comment"]] = relationship("Comment", foreign_keys=[shared_comment_id])  # noqa: F821
    reply_to: Mapped[Optional["Message"]] = relationship("Message", remote_side=[id])
