from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.config import EVENT_TYPE_NAME_MAX_LENGTH
from app.database import Base


class EventType(Base):
    """Tipo de evento ("Esporte", "Shows", "Gastronomia"...) — tag livre criada
    pelos próprios usuários ao publicar um evento e reaproveitável por todos
    a partir daí (ver services/event_type.py::resolve_names).

    `key` é a forma normalizada (minúsculas, sem acento, espaços colapsados)
    e é o que garante unicidade: "Música", "musica" e "MÚSICA" viram a mesma
    tag. `name` guarda a grafia de quem criou primeiro, usada na exibição.
    """

    __tablename__ = "event_types"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    key: Mapped[str] = mapped_column(String(EVENT_TYPE_NAME_MAX_LENGTH), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(EVENT_TYPE_NAME_MAX_LENGTH), nullable=False)
    # "#RRGGBB" de EVENT_TYPE_COLORS, sorteada pelo hash do `key` na criação e
    # gravada — mudar a paleta depois não repinta tags que já existem.
    color: Mapped[str] = mapped_column(String(7), nullable=False)
    created_by_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class PostEventType(Base):
    """Associação N:N evento (Post com category == "evento") ↔ tipo."""

    __tablename__ = "post_event_types"

    post_id: Mapped[int] = mapped_column(
        ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True
    )
    event_type_id: Mapped[int] = mapped_column(
        ForeignKey("event_types.id", ondelete="CASCADE"), primary_key=True, index=True
    )
