from sqlalchemy import func
from sqlalchemy.orm import Session, defer

from app.models.municipality import Municipality
from app.models.place_name import PlaceName
from app.models.state import State


def _like(term: str) -> str:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _box_distance(model, near: tuple[float, float]):
    """Distância² (graus) do ponto até a caixa da linha — 0 se está dentro.
    Pra os candidatos já virem do banco pelos mais perto: com um termo comum
    ("vila"), o corte em `limit` deixaria os próximos de fora."""
    x, y = near
    dx = func.greatest(model.min_lng - x, 0, x - model.max_lng)
    dy = func.greatest(model.min_lat - y, 0, y - model.max_lat)
    return dx * dx + dy * dy


def search_places(db: Session, term: str, limit: int, near: tuple[float, float] | None = None) -> list[tuple]:
    """Bairros/distritos/subdistritos cujo nome normalizado contém `term`
    (já normalizado), com nome, UF e caixa do município — os mais perto de
    `near` ([lng, lat]) primeiro, se vier."""
    query = (
        db.query(
            PlaceName, Municipality.name, Municipality.state,
            Municipality.min_lng, Municipality.min_lat, Municipality.max_lng, Municipality.max_lat,
        )
        .join(Municipality, Municipality.id == PlaceName.municipality_id)
        .filter(PlaceName.key.like(_like(term)))
    )
    if near is not None:
        query = query.order_by(_box_distance(PlaceName, near))
    return query.limit(limit).all()


def search_municipalities(
    db: Session, term: str, limit: int, near: tuple[float, float] | None = None
) -> list[Municipality]:
    query = (
        db.query(Municipality)
        .options(defer(Municipality.polygons), defer(Municipality.polygons_low))
        .filter(Municipality.key.like(_like(term)))
    )
    if near is not None:
        query = query.order_by(_box_distance(Municipality, near))
    return query.limit(limit).all()


def state_bounds(db: Session) -> dict[str, tuple[float, float, float, float]]:
    """Caixa de cada UF, a partir dos municípios dela."""
    rows = (
        db.query(
            Municipality.state,
            func.min(Municipality.min_lng), func.min(Municipality.min_lat),
            func.max(Municipality.max_lng), func.max(Municipality.max_lat),
        )
        .group_by(Municipality.state)
        .all()
    )
    return {uf: (w, s, e, n) for uf, w, s, e, n in rows}


def replace_osm(db: Session, municipality_id: int, rows: list[dict]) -> None:
    db.query(PlaceName).filter(
        PlaceName.municipality_id == municipality_id, PlaceName.source == "osm"
    ).delete(synchronize_session=False)
    if rows:
        db.bulk_insert_mappings(PlaceName, rows)
    db.commit()


def get_state(db: Session, uf: str) -> State | None:
    return db.get(State, uf.upper())


def all_states(db: Session) -> list[State]:
    return db.query(State).order_by(State.uf).all()
