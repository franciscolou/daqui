from sqlalchemy import func
from sqlalchemy.orm import Session, defer

from app.core.text import fold
from app.models.municipality import Municipality


def in_bbox(
    db: Session,
    west: float,
    south: float,
    east: float,
    north: float,
    *,
    limit: int,
    low_detail: bool,
    state: str | None = None,
) -> tuple[list[Municipality], bool]:
    """Municípios cuja caixa envolvente cruza o recorte, os mais perto do
    centro dele primeiro — primeiro pela distância até a caixa (0 = o centro
    está dentro dela), depois até o rótulo. Devolve também se cortou no
    `limit`. Carrega só a geometria na resolução pedida. `state` restringe a
    uma UF (estado aberto em municípios no zoom de país)."""
    cx, cy = (west + east) / 2, (south + north) / 2
    dx = func.greatest(Municipality.min_lng - cx, 0, cx - Municipality.max_lng)
    dy = func.greatest(Municipality.min_lat - cy, 0, cy - Municipality.max_lat)
    to_center = func.power(Municipality.center_lng - cx, 2) + func.power(Municipality.center_lat - cy, 2)
    query = (
        db.query(Municipality)
        .options(defer(Municipality.polygons if low_detail else Municipality.polygons_low))
        .filter(
            Municipality.min_lng <= east,
            Municipality.max_lng >= west,
            Municipality.min_lat <= north,
            Municipality.max_lat >= south,
        )
    )
    if state:
        query = query.filter(Municipality.state == state.upper())
    rows = (
        query
        .order_by(dx * dx + dy * dy, to_center)
        .limit(limit + 1)
        .all()
    )
    return rows[:limit], len(rows) > limit


def by_city(db: Session, city: str, state: str) -> Municipality | None:
    return (
        db.query(Municipality)
        .options(defer(Municipality.polygons), defer(Municipality.polygons_low))
        .filter(Municipality.state == state.upper(), Municipality.key == fold(city))
        .first()
    )


def containing_box(db: Session, lng: float, lat: float) -> list[Municipality]:
    """Municípios cuja caixa contém o ponto (candidatos — quem chama confere
    o polígono). Com o contorno detalhado carregado."""
    return (
        db.query(Municipality)
        .options(defer(Municipality.polygons_low))
        .filter(
            Municipality.min_lng <= lng, Municipality.max_lng >= lng,
            Municipality.min_lat <= lat, Municipality.max_lat >= lat,
        )
        .all()
    )
