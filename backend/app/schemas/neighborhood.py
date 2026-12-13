from typing import Literal

from pydantic import BaseModel

from app.schemas.post import EventTypeRef

# ready = polígonos no cache; pending = buscando em segundo plano (o app tenta
# de novo em instantes); unavailable = o provedor falhou há pouco ou a cidade
# não tem bairros mapeados — o painel segue funcionando, só sem o desenho.
BoundariesStatus = Literal["ready", "pending", "unavailable"]
# neighborhood = bairro (OSM); district = distrito oficial (IBGE), usado
# quando a cidade não tem bairros mapeados — ver services/neighborhood.py::_resolve.
SubdivisionKind = Literal["neighborhood", "district"]


class NeighborhoodStats(BaseModel):
    name: str
    key: str  # nome normalizado (core/text.py::fold) — casa polígono ↔ estatística
    residents: int = 0
    present_now: int = 0
    posts_total: int = 0
    posts_recent: int = 0
    events_total: int = 0
    events_active: int = 0
    has_boundary: bool = False
    kind: SubdivisionKind = "neighborhood"


class NeighborhoodsOverview(BaseModel):
    code: int | None = None  # código IBGE do município (None = malha não importada)
    city: str
    state: str
    boundaries_status: BoundariesStatus
    neighborhoods: list[NeighborhoodStats]


class NeighborhoodBoundary(BaseModel):
    name: str
    key: str
    kind: SubdivisionKind = "neighborhood"
    polygons: list[list[list[list[float]]]]  # MultiPolygon (GeoJSON, [lng, lat])
    center: list[float]  # [lng, lat]
    bbox: list[float]  # [west, south, east, north]


class NeighborhoodBoundaries(BaseModel):
    code: int | None = None  # código IBGE do município (None = malha não importada)
    city: str
    state: str
    # "pending" pode vir já com `neighborhoods` preenchido: os distritos do
    # IBGE, mostrados enquanto o Overpass ainda procura bairros.
    status: BoundariesStatus
    neighborhoods: list[NeighborhoodBoundary]
    # Rótulo/caixa do município — onde abrir o mapa enquanto (ou se) os
    # bairros não chegam.
    center: list[float] | None = None
    bbox: list[float] | None = None


class NeighborhoodBoundariesBatch(BaseModel):
    cities: list[NeighborhoodBoundaries]


class MunicipalityStats(BaseModel):
    residents: int = 0
    present_now: int = 0
    posts_total: int = 0
    posts_recent: int = 0
    events_total: int = 0
    events_active: int = 0


class MunicipalityArea(BaseModel):
    code: int
    name: str
    state: str
    polygons: list[list[list[list[float]]]]  # MultiPolygon (GeoJSON, [lng, lat])
    center: list[float]  # [lng, lat]
    bbox: list[float]  # [west, south, east, north]
    stats: MunicipalityStats


class MunicipalitiesView(BaseModel):
    # Mais perto do centro do recorte primeiro.
    municipalities: list[MunicipalityArea]
    # Recorte grande demais: só os `MUNICIPALITIES_MAX_PER_VIEW` mais centrais.
    truncated: bool


class NeighborhoodEvent(BaseModel):
    public_id: str
    author_username: str
    title: str
    location: str | None = None
    next_date: str  # próximo dia do evento a partir de hoje (ISO)
    days_count: int = 1
    # Dias (ISO) em que ele aparece na agenda — os dele dentro do horizonte em
    # que ficou entre os mais "quentes" do dia.
    dates: list[str] = []
    event_time: str | None = None
    event_end_time: str | None = None
    all_day: bool = False
    going_count: int = 0
    interested_count: int = 0
    event_types: list[EventTypeRef] = []


class NeighborhoodDetail(BaseModel):
    stats: NeighborhoodStats
    agenda: list[NeighborhoodEvent]


# Resultado da busca do painel (GET /neighborhoods/search): estado, cidade ou
# algo do nível de bairro (bairro, distrito, subdistrito).
PlaceKind = Literal["state", "city", "neighborhood", "district", "subdistrict"]


class PlaceSearchResult(BaseModel):
    kind: PlaceKind
    name: str
    key: str  # nome normalizado — casa com a `key` da área desenhada no mapa
    city: str | None = None  # município (None pra estado)
    state: str  # UF
    code: int | None = None  # código IBGE do município (None pra estado)
    center: list[float]  # [lng, lat]
    bbox: list[float]  # [west, south, east, north]
    city_bbox: list[float] | None = None  # caixa do município (None pra estado)


class StateArea(BaseModel):
    uf: str
    name: str
    polygons: list[list[list[list[float]]]]  # MultiPolygon (GeoJSON, [lng, lat])
    center: list[float]  # [lng, lat] — ponto do rótulo
    bbox: list[float]  # [west, south, east, north]
    stats: MunicipalityStats  # soma dos municípios da UF


class StatesView(BaseModel):
    states: list[StateArea]


class StateOutline(BaseModel):
    uf: str
    name: str
    polygons: list[list[list[list[float]]]]  # MultiPolygon (GeoJSON, [lng, lat])
    bbox: list[float]  # [west, south, east, north]
