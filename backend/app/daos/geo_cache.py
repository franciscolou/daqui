from datetime import datetime, timedelta, timezone

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.geo_cache import GeoCacheEntry, GeoCacheKind


def get(db: Session, kind: GeoCacheKind, cache_key: str) -> GeoCacheEntry | None:
    row = (
        db.query(GeoCacheEntry)
        .filter(GeoCacheEntry.kind == kind, GeoCacheEntry.cache_key == cache_key)
        .first()
    )
    if row:
        expires_at = row.expires_at
        if expires_at.tzinfo is None:  # SQLite não guarda tz — mesmo caso de models/mute.py::is_active
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at <= datetime.now(timezone.utc):
            return None  # expirado = miss; upsert() sobrescreve na próxima escrita
    return row


def upsert(
    db: Session,
    kind: GeoCacheKind,
    cache_key: str,
    payload: dict | list,
    provider: str,
    ttl_seconds: int,
) -> None:
    """INSERT ... ON CONFLICT DO UPDATE atômico — um "SELECT e depois INSERT"
    quebra com UniqueViolation quando dois requests concorrentes erram o
    cache pra mesma chave (ex.: o app chamando /geo/resolve duas vezes ao
    abrir) e ambos tentam inserir; aqui o segundo só sobrescreve."""
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds)
    stmt = pg_insert(GeoCacheEntry).values(
        kind=kind, cache_key=cache_key, payload=payload, provider=provider, expires_at=expires_at
    )
    stmt = stmt.on_conflict_do_update(
        constraint="uq_geo_cache_kind_key",
        set_={"payload": stmt.excluded.payload, "provider": stmt.excluded.provider, "expires_at": stmt.excluded.expires_at},
    )
    db.execute(stmt)
    db.commit()
