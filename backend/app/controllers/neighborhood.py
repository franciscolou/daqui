from collections.abc import Callable

from fastapi import Depends, HTTPException, Path, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, get_db
from app.core.rate_limit import rate_limit_on_demand
from app.models.user import User
from app.schemas.neighborhood import (
    MunicipalitiesView,
    NeighborhoodBoundariesBatch,
    NeighborhoodDetail,
    NeighborhoodsOverview,
    PlaceSearchResult,
    StateOutline,
    StatesView,
)
from app.services import neighborhood


# `city`/`state` opcionais: sem eles, a cidade do próprio usuário.
def get_overview(
    city: str | None = Query(None, max_length=120),
    state: str | None = Query(None, max_length=2),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NeighborhoodsOverview:
    return neighborhood.get_overview(db, city, state, current_user)


def _parse_codes(codes: str | None) -> list[int] | None:
    if not codes:
        return None
    try:
        return [int(c) for c in codes.split(",") if c.strip()]
    except ValueError:
        raise HTTPException(status_code=400, detail="Códigos de município inválidos.") from None


# `codes` (municípios do IBGE separados por vírgula, mais prioritário
# primeiro) ou `city`/`state` (padrão: a cidade do usuário). Só conta no
# rate limit "geo" quando vai de fato gerar consulta nova ao Overpass.
def get_boundaries(
    city: str | None = Query(None, max_length=120),
    state: str | None = Query(None, max_length=2),
    codes: str | None = Query(None, max_length=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    charge_rate_limit: Callable[[], None] = rate_limit_on_demand("geo"),
) -> NeighborhoodBoundariesBatch:
    return neighborhood.get_boundaries(db, city, state, _parse_codes(codes), current_user, on_miss=charge_rate_limit)


def get_municipalities(
    min_lat: float = Query(..., ge=-90, le=90),
    min_lng: float = Query(..., ge=-180, le=180),
    max_lat: float = Query(..., ge=-90, le=90),
    max_lng: float = Query(..., ge=-180, le=180),
    zoom: float = Query(..., ge=0, le=24),
    # Só os de uma UF (estado tocado no zoom de país, ver app/neighborhoods).
    state: str | None = Query(None, min_length=2, max_length=2),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MunicipalitiesView:
    return neighborhood.get_municipalities(db, min_lng, min_lat, max_lng, max_lat, zoom, state)


def search(
    q: str = Query(..., min_length=1, max_length=80),
    near_lat: float | None = Query(None, ge=-90, le=90),
    near_lng: float | None = Query(None, ge=-180, le=180),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[PlaceSearchResult]:
    near = (near_lng, near_lat) if near_lat is not None and near_lng is not None else None
    return neighborhood.search_places(db, q, near)


def get_states(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> StatesView:
    return neighborhood.get_states(db)


def get_state_outline(
    uf: str = Path(..., min_length=2, max_length=2),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> StateOutline:
    return neighborhood.get_state_outline(db, uf)


def get_detail(
    name: str = Query(..., max_length=120),
    city: str | None = Query(None, max_length=120),
    state: str | None = Query(None, max_length=2),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NeighborhoodDetail:
    return neighborhood.get_detail(db, name, city, state, current_user)
