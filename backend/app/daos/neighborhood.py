"""Agregados por bairro (painel "Bairros") — tudo do nosso banco, nenhum
provedor externo. Cada função é um GROUP BY só, pra cidade inteira de uma vez.

`Post` não guarda cidade (só `neighborhood`, herdado do autor), então posts
são escopados pela cidade/UF do autor. A presença usa `User.current_city`/
`current_state` (gravados junto do bairro em /geo/presence); presença antiga,
de antes dessas colunas, cai na cidade de cadastro.

Cidade sempre junto da UF: nome de município repete entre estados.
"""
from datetime import date, datetime

from sqlalchemy import case, func
from sqlalchemy.orm import Session

from app.core.text import fold, sql_fold
from app.models.post import Post, PostCategory
from app.models.user import AccountType, User


def _presence_city():
    return func.coalesce(User.current_city, User.city)


def _presence_state():
    return func.coalesce(User.current_state, User.state)


def residents_by_neighborhood(db: Session, city: str, state: str) -> dict[str, int]:
    rows = (
        db.query(User.neighborhood, func.count(User.id))
        # Conta empresarial não é moradora (o bairro dela é só de atuação).
        .filter(
            User.city == city, User.state == state, User.neighborhood != "",
            User.account_type == AccountType.PERSONAL,
        )
        .group_by(User.neighborhood)
        .all()
    )
    return {name: count for name, count in rows}


def present_by_neighborhood(db: Session, city: str, state: str, since: datetime) -> dict[str, int]:
    """Quem foi visto (GPS, /geo/presence) em cada bairro da cidade desde
    `since`, chaveado pelo nome normalizado (`fold`)."""
    rows = (
        db.query(User.current_neighborhood, func.count(User.id))
        .filter(
            User.current_neighborhood.isnot(None),
            User.current_neighborhood_at >= since,
            _presence_city() == city,
            _presence_state() == state,
        )
        .group_by(User.current_neighborhood)
        .all()
    )
    out: dict[str, int] = {}
    for name, count in rows:
        k = fold(name or "")
        out[k] = out.get(k, 0) + count
    return out


def post_counts_by_neighborhood(
    db: Session, city: str, state: str, recent_since: datetime, today: date
) -> dict[str, dict[str, int]]:
    is_event = Post.category == PostCategory.EVENTO
    rows = (
        db.query(
            Post.neighborhood,
            func.count(Post.id),
            func.sum(case((Post.created_at >= recent_since, 1), else_=0)),
            func.sum(case((is_event, 1), else_=0)),
            func.sum(case(((is_event) & (Post.event_ends_on >= today), 1), else_=0)),
        )
        .join(User, User.id == Post.author_id)
        .filter(User.city == city, User.state == state, Post.neighborhood != "", Post.moderation_deleted_at.is_(None))
        .group_by(Post.neighborhood)
        .all()
    )
    return {
        name: {
            "posts_total": total,
            "posts_recent": int(recent or 0),
            "events_total": int(events or 0),
            "events_active": int(active or 0),
        }
        for name, total, recent, events, active in rows
    }


def upcoming_events(db: Session, neighborhood: str, city: str, state: str, today: date, limit: int) -> list[Post]:
    return (
        db.query(Post)
        .join(User, User.id == Post.author_id)
        .filter(
            sql_fold(Post.neighborhood) == fold(neighborhood),
            User.city == city,
            User.state == state,
            Post.category == PostCategory.EVENTO,
            Post.event_ends_on >= today,
            Post.moderation_deleted_at.is_(None),
        )
        .order_by(Post.event_ends_on.asc(), Post.id.asc())
        .limit(limit)
        .all()
    )


def stats_by_city(
    db: Session, states: set[str], recent_since: datetime, present_since: datetime, today: date
) -> dict[tuple[str, str], dict[str, int]]:
    """Os mesmos agregados de bairro, somados por município — (UF, cidade
    normalizada) → contagens. Três GROUP BY, restritos às UFs pedidas (as do
    recorte do mapa)."""
    out: dict[tuple[str, str], dict[str, int]] = {}

    def entry(state: str, city: str) -> dict[str, int]:
        key = (state, fold(city or ""))
        if key not in out:
            out[key] = {
                "residents": 0, "present_now": 0, "posts_total": 0,
                "posts_recent": 0, "events_total": 0, "events_active": 0,
            }
        return out[key]

    for state, city, count in (
        db.query(User.state, User.city, func.count(User.id))
        .filter(User.state.in_(states), User.account_type == AccountType.PERSONAL)
        .group_by(User.state, User.city)
        .all()
    ):
        entry(state, city)["residents"] += count

    pstate, pcity = _presence_state(), _presence_city()
    for state, city, count in (
        db.query(pstate, pcity, func.count(User.id))
        .filter(
            User.current_neighborhood.isnot(None),
            User.current_neighborhood_at >= present_since,
            pstate.in_(states),
        )
        .group_by(pstate, pcity)
        .all()
    ):
        entry(state, city)["present_now"] += count

    is_event = Post.category == PostCategory.EVENTO
    for state, city, total, recent, events, active in (
        db.query(
            User.state,
            User.city,
            func.count(Post.id),
            func.sum(case((Post.created_at >= recent_since, 1), else_=0)),
            func.sum(case((is_event, 1), else_=0)),
            func.sum(case(((is_event) & (Post.event_ends_on >= today), 1), else_=0)),
        )
        .join(User, User.id == Post.author_id)
        .filter(User.state.in_(states), Post.moderation_deleted_at.is_(None))
        .group_by(User.state, User.city)
        .all()
    ):
        e = entry(state, city)
        e["posts_total"] += total
        e["posts_recent"] += int(recent or 0)
        e["events_total"] += int(events or 0)
        e["events_active"] += int(active or 0)
    return out
