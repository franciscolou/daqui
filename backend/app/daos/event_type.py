from datetime import date

from sqlalchemy import desc, func
from sqlalchemy.orm import Session

from app.core.text import like_pattern
from app.models.event_type import EventType, PostEventType
from app.models.post import Post, PostCategory


def get_by_key(db: Session, key: str) -> EventType | None:
    return db.query(EventType).filter(EventType.key == key).first()


def create(
    db: Session, *, key: str, name: str, color: str, created_by_id: int | None
) -> EventType:
    event_type = EventType(key=key, name=name, color=color, created_by_id=created_by_id)
    db.add(event_type)
    db.flush()
    return event_type


def search_with_active_counts(
    db: Session, folded_query: str, today: date, limit: int
) -> list[tuple[EventType, int]]:
    """Tipos cujo `key` contém o termo (vazio = todos), cada um com quantos
    eventos ATIVOS (último dia >= hoje, não removidos pela moderação) o usam.
    Mais usados primeiro — é a ordem que faz sentido tanto no dropdown do
    formulário quanto no filtro do mapa."""
    active_count = (
        func.count(Post.id)
        .filter(
            Post.category == PostCategory.EVENTO,
            Post.moderation_deleted_at.is_(None),
            Post.event_ends_on >= today,
        )
        .label("active_count")
    )
    q = (
        db.query(EventType, active_count)
        .outerjoin(PostEventType, PostEventType.event_type_id == EventType.id)
        .outerjoin(Post, Post.id == PostEventType.post_id)
        .group_by(EventType.id)
    )
    if folded_query:
        q = q.filter(EventType.key.like(like_pattern(folded_query), escape="\\"))
    return q.order_by(desc(active_count), EventType.name).limit(limit).all()
