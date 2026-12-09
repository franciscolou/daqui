from datetime import date

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import (
    EVENT_TYPE_COLORS,
    EVENT_TYPE_NAME_MAX_LENGTH,
    EVENT_TYPE_SEARCH_LIMIT,
    EVENT_TYPES_MAX_PER_EVENT,
)
from app.core.text import fold, stable_hash
from app.daos import event_type as event_type_dao
from app.models.event_type import EventType
from app.models.user import User
from app.schemas.event_type import EventTypeOut


def search(db: Session, query: str | None, limit: int | None = None) -> list[EventTypeOut]:
    rows = event_type_dao.search_with_active_counts(
        db,
        fold(query or ""),
        date.today(),
        min(limit or EVENT_TYPE_SEARCH_LIMIT, EVENT_TYPE_SEARCH_LIMIT),
    )
    return [
        EventTypeOut(id=t.id, name=t.name, color=t.color, active_count=count) for t, count in rows
    ]


def color_for_key(key: str) -> str:
    return EVENT_TYPE_COLORS[stable_hash(key) % len(EVENT_TYPE_COLORS)]


def _display_name(raw: str) -> str:
    """Espaços colapsados e primeira letra maiúscula ("shows ao vivo" →
    "Shows ao vivo") — o resto da grafia de quem criou é preservado."""
    name = " ".join(raw.split())
    return name[:1].upper() + name[1:]


def resolve_names(db: Session, user: User, names: list[str]) -> list[EventType]:
    """Converte os nomes escolhidos no formulário em tipos — reaproveitando
    os existentes (comparação sem acento/caixa, ver core/text.py::fold) e
    criando os novos na hora. Duplicatas na própria lista são ignoradas."""
    resolved: list[EventType] = []
    seen: set[str] = set()
    for raw in names:
        if not isinstance(raw, str):
            continue
        name = _display_name(raw)
        key = fold(name)
        if not key or key in seen:
            continue
        if len(name) > EVENT_TYPE_NAME_MAX_LENGTH:
            raise HTTPException(
                status_code=400,
                detail=f"Tipo de evento com até {EVENT_TYPE_NAME_MAX_LENGTH} caracteres",
            )
        seen.add(key)
        existing = event_type_dao.get_by_key(db, key)
        resolved.append(
            existing
            or event_type_dao.create(
                db, key=key, name=name, color=color_for_key(key), created_by_id=user.id
            )
        )
    if not resolved:
        raise HTTPException(status_code=400, detail="Escolha ao menos um tipo para o evento")
    if len(resolved) > EVENT_TYPES_MAX_PER_EVENT:
        raise HTTPException(
            status_code=400,
            detail=f"No máximo {EVENT_TYPES_MAX_PER_EVENT} tipos por evento",
        )
    return resolved
