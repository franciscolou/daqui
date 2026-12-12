from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class UserBlock(Base):
    """`blocker` bloqueou `blocked`. O efeito é nos dois sentidos (ver
    services/block.py): um deixa de ver o conteúdo do outro (feed, mapa,
    perfil, post, comentários, busca), nenhum notifica o outro e não há DM
    entre eles. Só quem bloqueou pode desfazer — exigência das lojas (Apple
    1.2 / Google Play UGC) pra apps com conteúdo de usuário."""

    __tablename__ = "user_blocks"
    __table_args__ = (UniqueConstraint("blocker_id", "blocked_id", name="uq_user_blocks_pair"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    blocker_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    blocked_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
