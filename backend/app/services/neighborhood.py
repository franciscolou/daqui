"""Painel "Bairros": limites de cada bairro no mapa + características (posts,
eventos, moradores, quem está lá agora) — de todas as cidades do recorte do
mapa, não só a do usuário.

Peso nas APIs de localização:
- Municípios (contornos no zoom distante e "quais cidades estão no recorte")
  vêm da malha do IBGE já importada no nosso banco (models/municipality.py):
  zero chamada externa.
- Estatísticas são só GROUP BY no nosso banco.
- O único custo externo são os polígonos dos bairros — UMA consulta ao
  Overpass por cidade (core/geocoding/boundaries.py), lenta (~40s no Rio),
  guardada em `geo_cache` por `NEIGHBORHOOD_BOUNDARIES_TTL_DAYS`. O custo
  cresce com o número de cidades distintas visitadas, não com usuários nem
  com movimentos do mapa. As buscas passam por uma FILA ÚNICA (`_Queue`):
  uma cidade por vez, com `NEIGHBORHOOD_BOUNDARIES_MIN_INTERVAL_SECONDS` de
  respiro entre consultas, a cidade pedida mais recentemente na frente (é
  onde o usuário está olhando) e no máximo `NEIGHBORHOOD_BOUNDARIES_QUEUE_MAX`
  esperando. Enquanto não chega, o endpoint responde "pending" e o app
  pergunta de novo. Falha do Overpass não é cacheada (mesma regra do resto de
  services/geo.py), mas segura novas tentativas pra mesma cidade por
  `NEIGHBORHOOD_BOUNDARIES_RETRY_AFTER_SECONDS`.

Fila, "falhou há pouco" e o worker são estado em memória — mesma premissa de
processo único do `_nearby_locks` em services/geo.py (ver CLAUDE.md, "Estado
em memória de processo único"); com N réplicas, no pior caso cada uma faz a
sua consulta uma vez, e o resultado vai pro mesmo banco.
"""
import logging
import math
import threading
import time
from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core import geocoding
from app.core.config import (
    MUNICIPALITIES_DETAIL_ZOOM,
    MUNICIPALITIES_MAX_PER_STATE,
    MUNICIPALITIES_MAX_PER_VIEW,
    NEIGHBORHOOD_AGENDA_CANDIDATES,
    NEIGHBORHOOD_AGENDA_HORIZON_DAYS,
    NEIGHBORHOOD_AGENDA_PER_DAY,
    NEIGHBORHOOD_AGENDA_WEIGHTS,
    NEIGHBORHOOD_BOUNDARIES_CACHE_VERSION,
    NEIGHBORHOOD_BOUNDARIES_EMPTY_TTL_DAYS,
    NEIGHBORHOOD_BOUNDARIES_MAX_CITIES_PER_REQUEST,
    NEIGHBORHOOD_BOUNDARIES_MIN_COVERAGE,
    NEIGHBORHOOD_BOUNDARIES_MIN_INTERVAL_SECONDS,
    NEIGHBORHOOD_BOUNDARIES_QUEUE_MAX,
    NEIGHBORHOOD_BOUNDARIES_RETRY_AFTER_SECONDS,
    NEIGHBORHOOD_BOUNDARIES_TTL_DAYS,
    NEIGHBORHOOD_LOCATE_CACHE_SECONDS,
    NEIGHBORHOOD_PRESENCE_WINDOW_MINUTES,
    NEIGHBORHOOD_RECENT_POSTS_DAYS,
    NEIGHBORHOOD_SEARCH_CANDIDATES,
    NEIGHBORHOOD_SEARCH_LIMIT,
    NEIGHBORHOOD_SEARCH_MIN_CHARS,
)
from app.core.geocoding.types import STATE_UF
from app.core.geometry import label_point, polygons_area, polygons_contain
from app.core.text import fold
from app.daos import district as district_dao
from app.daos import geo_cache as geo_cache_dao
from app.daos import municipality as municipality_dao
from app.daos import neighborhood as neighborhood_dao
from app.daos import place_name as place_name_dao
from app.database import SessionLocal
from app.models.district import District
from app.models.geo_cache import GeoCacheKind
from app.models.municipality import Municipality
from app.models.place_name import PlaceName
from app.models.post import Post
from app.schemas.neighborhood import (
    BoundariesStatus,
    MunicipalitiesView,
    MunicipalityArea,
    MunicipalityStats,
    NeighborhoodBoundaries,
    NeighborhoodBoundariesBatch,
    NeighborhoodBoundary,
    NeighborhoodDetail,
    NeighborhoodEvent,
    NeighborhoodsOverview,
    NeighborhoodStats,
    PlaceSearchResult,
    StateArea,
    StateOutline,
    StatesView,
)
from app.schemas.post import EventTypeRef

logger = logging.getLogger(__name__)


def _cache_key(city: str, state: str) -> str:
    return f"v{NEIGHBORHOOD_BOUNDARIES_CACHE_VERSION}|{state.upper()}|{fold(city)}"


def _fetch(city: str, state: str, key: str) -> bool:
    """Uma consulta ao Overpass + grava no cache. False = falhou (não cacheia)."""
    try:
        result = geocoding.city_boundaries(city, state.upper())
        if result is None:
            return False
        ttl_days = NEIGHBORHOOD_BOUNDARIES_TTL_DAYS if result["places"] else NEIGHBORHOOD_BOUNDARIES_EMPTY_TTL_DAYS
        db = SessionLocal()
        try:
            geo_cache_dao.upsert(
                db, GeoCacheKind.BOUNDARIES, key, dict(result), provider="overpass", ttl_seconds=ttl_days * 86400
            )
        finally:
            db.close()
        return True
    except Exception:  # worker: nunca pode morrer em silêncio sem log
        logger.exception("Falha ao buscar limites de bairro de %s/%s", city, state)
        return False


class _Queue:
    """Fila única de buscas de limites no Overpass, consumida por UMA thread.

    Ordem: a cidade pedida por último vai pra frente (é pra onde o usuário
    está olhando agora); um lote (várias cidades do mesmo recorte) entra na
    frente mantendo a ordem dele — a mais perto do centro primeiro."""

    def __init__(self) -> None:
        self._cond = threading.Condition()
        self._items: list[tuple[str, str, str]] = []  # (key, city, state); [0] = próxima
        self._running: str | None = None
        self._failed_at: dict[str, float] = {}
        self._last_finished = 0.0
        self._worker: threading.Thread | None = None

    def status(self, key: str) -> BoundariesStatus | None:
        """"pending" se está na fila/rodando, "unavailable" se falhou há
        pouco, None se não está em lugar nenhum (dá pra enfileirar)."""
        with self._cond:
            if key == self._running or any(k == key for k, _, _ in self._items):
                return "pending"
            failed = self._failed_at.get(key)
            if failed is not None and time.monotonic() - failed < NEIGHBORHOOD_BOUNDARIES_RETRY_AFTER_SECONDS:
                return "unavailable"
            return None

    def push_front(self, entries: list[tuple[str, str, str]]) -> None:
        with self._cond:
            keys = {k for k, _, _ in entries}
            rest = [e for e in self._items if e[0] not in keys]
            fresh = [e for e in entries if e[0] != self._running]
            self._items = (fresh + rest)[:NEIGHBORHOOD_BOUNDARIES_QUEUE_MAX]
            for key, _, _ in fresh:
                self._failed_at.pop(key, None)
            if self._worker is None or not self._worker.is_alive():
                self._worker = threading.Thread(target=self._run, name="neighborhood-boundaries", daemon=True)
                self._worker.start()
            self._cond.notify()

    def _run(self) -> None:
        while True:
            with self._cond:
                while True:
                    if not self._items:
                        self._cond.wait()
                        continue
                    # Respiro entre consultas, esperando DENTRO da fila: o que
                    # for pedido nesse meio-tempo ainda pode passar na frente.
                    wait = NEIGHBORHOOD_BOUNDARIES_MIN_INTERVAL_SECONDS - (time.monotonic() - self._last_finished)
                    if wait <= 0:
                        break
                    self._cond.wait(wait)
                key, city, state = self._items.pop(0)
                self._running = key
            ok = _fetch(city, state, key)
            with self._cond:
                self._running = None
                self._last_finished = time.monotonic()
                if not ok:
                    self._failed_at[key] = time.monotonic()


_queue = _Queue()


# (status, bairros do OSM, sede do município segundo o OSM)
_Raw = tuple[BoundariesStatus, list[dict], list[float] | None]


def _cached(db: Session, city: str, state: str) -> _Raw | None:
    row = geo_cache_dao.get(db, GeoCacheKind.BOUNDARIES, _cache_key(city, state))
    if row is None:
        return None
    payload = row.payload
    # Entradas antigas guardavam só a lista de bairros (sem a sede).
    places, seat = (payload or [], None) if isinstance(payload, list) else (payload.get("places") or [], payload.get("seat"))
    return ("ready" if places else "unavailable"), places, seat


def _boundaries_many(
    db: Session, cities: list[tuple[str, str]], on_miss: Callable[[], None] | None = None
) -> list[_Raw]:
    """Polígonos cacheados de cada cidade; as que faltam entram na fila (na
    ordem dada, a primeira na frente) e respondem "pending"."""
    results: list[_Raw] = []
    missing: list[tuple[str, str, str]] = []
    for city, state in cities:
        hit = _cached(db, city, state)
        if hit is not None:
            results.append(hit)
            continue
        key = _cache_key(city, state)
        status = _queue.status(key)
        if status is None:
            missing.append((key, city, state))
            status = "pending"
        elif status == "pending":
            missing.append((key, city, state))  # já na fila: sobe pra frente
        results.append((status, [], None))
    if missing:
        if on_miss is not None and any(_queue.status(k) is None for k, _, _ in missing):
            on_miss()  # só conta no rate limit quando vai gerar consulta nova
        _queue.push_front(missing)
    return results


def _resolve_city(city: str | None, state: str | None, fallback_city: str, fallback_state: str) -> tuple[str, str]:
    city = (city or "").strip() or fallback_city
    state = (state or "").strip().upper() or fallback_state
    if not city or len(state) != 2:
        raise HTTPException(status_code=400, detail="Informe a cidade e a UF.")
    return city, state


def _covers_city(places: list[dict], seat: list[float] | None, mun: Municipality, districts: list[District]) -> bool:
    """Os "bairros" do OSM representam a cidade? Em cidade pequena o OSM
    costuma ter nesse nível só os distritos rurais, sem a sede — desenhá-los
    no lugar do município deixava um buraco justo onde fica a cidade. Exige
    que a sede esteja dentro de algum polígono: a do próprio OSM se veio, senão
    o rótulo do distrito-sede do IBGE; sem nenhuma das duas, uma cobertura
    mínima da área do município."""
    point = seat
    if point is None:
        head = next((d for d in districts if d.is_seat), None)
        point = [head.center_lng, head.center_lat] if head else None
    if point is not None:
        x, y = point
        return any(
            p["bbox"][0] <= x <= p["bbox"][2] and p["bbox"][1] <= y <= p["bbox"][3]
            and polygons_contain(p["polygons"], (x, y))
            for p in places
        )
    total = polygons_area(mun.polygons)
    return total > 0 and sum(polygons_area(p["polygons"]) for p in places) / total >= NEIGHBORHOOD_BOUNDARIES_MIN_COVERAGE


def _osm_place(p: dict) -> dict:
    out = {k: v for k, v in p.items() if k != "district"}
    out["kind"] = "district" if p.get("district") else "neighborhood"
    return out


def _osm_are_districts(places: list[dict], districts: list[District]) -> bool:
    """O que o OSM tem nesse nível são os distritos (mesmo conceito dos do
    IBGE) e não bairros? Pela tag `border_type=district` (consultas novas) ou,
    pro que já estava em cache sem ela, pelos nomes baterem com os distritos
    oficiais. Aí ficam os do IBGE: geometria oficial e sempre completa."""
    if len(districts) < 2:
        return False
    if sum(1 for p in places if p.get("district")) * 2 > len(places):
        return True
    official = {fold(d.name) for d in districts}
    return sum(1 for p in places if fold(p["name"]) in official) * 2 > len(places)


# Cidades cujos bairros do OSM já foram pro índice de busca nesta execução
# (processo único — ver docstring do módulo): reindexar é idempotente, isto
# só evita reescrever a cada leitura.
_osm_indexed: set[tuple[int, int]] = set()


def _index_osm(db: Session, mun: Municipality, places: list[dict]) -> None:
    """Põe os bairros do OSM que o painel desenha nesta cidade no índice de
    busca (`place_names`) — é como a busca acha bairros onde o IBGE não tem
    bairro oficial, sem consulta extra."""
    marker = (mun.id, len(places))
    if marker in _osm_indexed:
        return
    rows, seen = [], set()
    for p in places:
        key = fold(p["name"])
        if key in seen:
            continue
        seen.add(key)
        rows.append({
            "municipality_id": mun.id, "name": p["name"], "key": key, "kind": "neighborhood", "source": "osm",
            "center_lng": p["center"][0], "center_lat": p["center"][1],
            "min_lng": p["bbox"][0], "min_lat": p["bbox"][1], "max_lng": p["bbox"][2], "max_lat": p["bbox"][3],
        })
    try:
        place_name_dao.replace_osm(db, mun.id, rows)
        _osm_indexed.add(marker)
    except Exception:  # índice de busca nunca pode derrubar o painel
        db.rollback()
        logger.exception("Falha ao indexar bairros de %s/%s", mun.name, mun.state)


def _district_places(districts: list[District]) -> list[dict]:
    return [
        {
            "name": d.name,
            "polygons": d.polygons,
            "center": [d.center_lng, d.center_lat],
            "bbox": [d.min_lng, d.min_lat, d.max_lng, d.max_lat],
            "kind": "district",
        }
        for d in districts
    ]


def _resolve(db: Session, raw: _Raw, mun: Municipality | None) -> tuple[BoundariesStatus, list[dict]]:
    """Subdivisões a mostrar: os bairros do OSM se eles cobrem a cidade; senão
    os distritos oficiais do IBGE (do nosso banco — inclusive enquanto o
    Overpass ainda não respondeu, pra cidade nunca ficar sem nada). Município
    de um distrito só não tem subdivisão oficial: aí "unavailable"."""
    status, places, seat = raw
    if mun is None:  # malha do IBGE não importada: comportamento antigo
        return status, [_osm_place(p) for p in places]
    districts = district_dao.for_municipality(db, mun.id)
    if places and not _osm_are_districts(places, districts) and _covers_city(places, seat, mun, districts):
        _index_osm(db, mun, places)
        return "ready", [_osm_place(p) for p in places]
    if len(districts) >= 2:
        return ("pending" if status == "pending" else "ready"), _district_places(districts)
    return ("pending" if status == "pending" else "unavailable"), []


def _boundaries_out(
    city: str, state: str, status: BoundariesStatus, places: list[dict], mun: Municipality | None
) -> NeighborhoodBoundaries:
    return NeighborhoodBoundaries(
        code=mun.id if mun else None,
        city=city,
        state=state,
        status=status,
        neighborhoods=[NeighborhoodBoundary(key=fold(p["name"]), **p) for p in places],
        center=[mun.center_lng, mun.center_lat] if mun else None,
        bbox=[mun.min_lng, mun.min_lat, mun.max_lng, mun.max_lat] if mun else None,
    )


def get_boundaries(
    db: Session,
    city: str | None,
    state: str | None,
    codes: list[int] | None,
    user,
    on_miss: Callable[[], None] | None = None,
) -> NeighborhoodBoundariesBatch:
    """Por `codes` (municípios do IBGE, na ordem de prioridade) ou por
    cidade/UF (padrão: a do usuário)."""
    if codes:
        codes = list(dict.fromkeys(codes))[:NEIGHBORHOOD_BOUNDARIES_MAX_CITIES_PER_REQUEST]
        found = {m.id: m for m in db.query(Municipality).filter(Municipality.id.in_(codes)).all()}
        muns = [found[c] for c in codes if c in found]
        results = _boundaries_many(db, [(m.name, m.state) for m in muns], on_miss)
        return NeighborhoodBoundariesBatch(cities=[
            _boundaries_out(m.name, m.state, *_resolve(db, raw, m), m) for m, raw in zip(muns, results, strict=True)
        ])
    city, state = _resolve_city(city, state, user.city, user.state)
    mun = municipality_dao.by_city(db, city, state)
    raw = _boundaries_many(db, [(city, state)], on_miss)[0]
    return NeighborhoodBoundariesBatch(cities=[_boundaries_out(city, state, *_resolve(db, raw, mun), mun)])


def get_municipalities(
    db: Session, west: float, south: float, east: float, north: float, zoom: float, state: str | None = None
) -> MunicipalitiesView:
    """Contornos dos municípios no recorte + estatísticas de cada um — tudo do
    nosso banco (malha do IBGE importada), nenhuma consulta externa."""
    if west > east or south > north:
        raise HTTPException(status_code=400, detail="Recorte inválido.")
    low = zoom < MUNICIPALITIES_DETAIL_ZOOM
    muns, truncated = municipality_dao.in_bbox(
        db, west, south, east, north, limit=MUNICIPALITIES_MAX_PER_STATE if state else MUNICIPALITIES_MAX_PER_VIEW,
        low_detail=low, state=state,
    )
    now = datetime.now(timezone.utc)
    stats = neighborhood_dao.stats_by_city(
        db,
        {m.state for m in muns},
        recent_since=now - timedelta(days=NEIGHBORHOOD_RECENT_POSTS_DAYS),
        present_since=now - timedelta(minutes=NEIGHBORHOOD_PRESENCE_WINDOW_MINUTES),
        today=date.today(),
    ) if muns else {}
    return MunicipalitiesView(
        truncated=truncated,
        municipalities=[
            MunicipalityArea(
                code=m.id,
                name=m.name,
                state=m.state,
                polygons=m.polygons_low if low else m.polygons,
                center=[m.center_lng, m.center_lat],
                bbox=[m.min_lng, m.min_lat, m.max_lng, m.max_lat],
                stats=MunicipalityStats(**stats.get((m.state, m.key), {})),
            )
            for m in muns
        ],
    )


def _stats_by_key(db: Session, city: str, state: str) -> tuple[dict[str, NeighborhoodStats], dict[str, int]]:
    """Estatísticas por nome normalizado + a presença crua (por nome
    normalizado), pra completar bairros que só existem como polígono."""
    now = datetime.now(timezone.utc)
    residents = neighborhood_dao.residents_by_neighborhood(db, city, state)
    posts = neighborhood_dao.post_counts_by_neighborhood(
        db, city, state, recent_since=now - timedelta(days=NEIGHBORHOOD_RECENT_POSTS_DAYS), today=date.today()
    )
    present = neighborhood_dao.present_by_neighborhood(
        db, city, state, since=now - timedelta(minutes=NEIGHBORHOOD_PRESENCE_WINDOW_MINUTES)
    )

    stats: dict[str, NeighborhoodStats] = {}

    def entry(name: str) -> NeighborhoodStats:
        key = fold(name)
        if key not in stats:
            stats[key] = NeighborhoodStats(name=name, key=key)
        return stats[key]

    for name, count in residents.items():
        entry(name).residents += count
    for name, counts in posts.items():
        s = entry(name)
        s.posts_total += counts["posts_total"]
        s.posts_recent += counts["posts_recent"]
        s.events_total += counts["events_total"]
        s.events_active += counts["events_active"]
    for key, s in stats.items():
        s.present_now = present.get(key, 0)
    return stats, present


def get_overview(db: Session, city: str | None, state: str | None, user) -> NeighborhoodsOverview:
    city, state = _resolve_city(city, state, user.city, user.state)
    # Só lê o cache: quem enfileira a busca é /boundaries (que conta no rate
    # limit); o overview é chamado a cada foco da tela.
    mun = municipality_dao.by_city(db, city, state)
    raw = _cached(db, city, state) or ((_queue.status(_cache_key(city, state)) or "pending"), [], None)
    status, places = _resolve(db, raw, mun)
    stats, present = _stats_by_key(db, city, state)
    for place in places:
        key = fold(place["name"])
        if key not in stats:
            stats[key] = NeighborhoodStats(name=place["name"], key=key, present_now=present.get(key, 0))
        else:
            stats[key].name = place["name"]  # grafia do polígono (OSM ou IBGE)
        stats[key].has_boundary = True
        stats[key].kind = place["kind"]

    ordered = sorted(
        stats.values(),
        key=lambda s: (-(s.posts_total + s.residents + s.present_now), s.name),
    )
    return NeighborhoodsOverview(
        code=mun.id if mun else None, city=city, state=state, boundaries_status=status, neighborhoods=ordered
    )


def get_detail(db: Session, name: str, city: str | None, state: str | None, user) -> NeighborhoodDetail:
    city, state = _resolve_city(city, state, user.city, user.state)
    name = (name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Informe o bairro.")
    key = fold(name)
    all_stats, present = _stats_by_key(db, city, state)
    # Bairro sem morador nem post (só polígono) não entra no agregado.
    stats = all_stats.get(key) or NeighborhoodStats(name=name, key=key, present_now=present.get(key, 0))

    # Agenda (calendário em colunas no app): em cada dia dos próximos
    # NEIGHBORHOOD_AGENDA_HORIZON_DAYS ficam os mais "quentes" daquele dia
    # (presença confirmada pesa mais que curtida) — poucas vagas por dia, pra
    # não poluir. Evento de vários dias entra em cada dia em que ganhou vaga
    # (`dates`).
    today = date.today()
    today_iso = today.isoformat()
    horizon_iso = (today + timedelta(days=NEIGHBORHOOD_AGENDA_HORIZON_DAYS)).isoformat()
    candidates = neighborhood_dao.upcoming_events(
        db, name, city, state, today=today, limit=NEIGHBORHOOD_AGENDA_CANDIDATES
    )
    by_day: dict[str, list[Post]] = {}
    for post in candidates:
        for d in set((post.details or {}).get("event_dates") or []):
            if today_iso <= d <= horizon_iso:
                by_day.setdefault(d, []).append(post)
    placed: dict[int, list[str]] = {}
    for d, posts in by_day.items():
        for post in sorted(posts, key=_event_score, reverse=True)[:NEIGHBORHOOD_AGENDA_PER_DAY]:
            placed.setdefault(post.id, []).append(d)
    agenda = [_agenda_item(p, today, sorted(placed[p.id])) for p in candidates if p.id in placed]
    agenda.sort(key=lambda e: (e.next_date, e.event_time or "", -e.going_count))
    return NeighborhoodDetail(stats=stats, agenda=agenda)


def _event_score(post: Post) -> float:
    w = NEIGHBORHOOD_AGENDA_WEIGHTS
    return (
        w["going"] * (post.going_count or 0)
        + w["interested"] * (post.interested_count or 0)
        + w["comments"] * (post.comments_count or 0)
        + w["likes"] * (post.likes_count or 0)
        + w["shares"] * (post.shares_count or 0)
    )


def _agenda_item(post: Post, today: date, shown_dates: list[str]) -> NeighborhoodEvent:
    details = post.details or {}
    dates = sorted(details.get("event_dates") or [])
    today_iso = today.isoformat()
    # Evento de vários dias já começado: entra na agenda pelo próximo dia dele.
    upcoming = [d for d in dates if d >= today_iso]
    return NeighborhoodEvent(
        public_id=post.public_id,
        author_username=post.author.username,
        title=post.title or (post.content or "")[:80],
        location=post.location or details.get("location"),
        next_date=upcoming[0] if upcoming else (dates[-1] if dates else today_iso),
        days_count=len(dates),
        dates=shown_dates,
        event_time=details.get("event_time"),
        event_end_time=details.get("event_end_time"),
        all_day=bool(details.get("all_day")),
        going_count=post.going_count or 0,
        interested_count=post.interested_count or 0,
        event_types=[EventTypeRef.model_validate(t) for t in post.event_types],
    )


# ── Busca (GET /neighborhoods/search) ─────────────────────────────────────
# Tudo do nosso banco: estados e cidades (malha do IBGE), bairros/distritos/
# subdistritos (`place_names`). Nenhum provedor externo.

_KIND_WEIGHT = {"state": 0, "city": 1, "neighborhood": 2, "district": 2, "subdistrict": 3}
# Mesmo nome no mesmo município vindo de fontes diferentes: fica o que o
# painel desenha (OSM), depois bairro oficial, distrito, subdistrito.
_PLACE_PRIORITY = {("neighborhood", "osm"): 0, ("neighborhood", "ibge"): 1, ("district", "ibge"): 2, ("subdistrict", "ibge"): 3}
_SMALL_WORDS = {"de", "do", "da", "dos", "das"}
_state_bounds: dict[str, tuple[float, float, float, float]] | None = None


def _state_name(lower: str) -> str:
    return " ".join(w if w in _SMALL_WORDS else w[:1].upper() + w[1:] for w in lower.split())


def _match_score(key: str, term: str) -> int:
    if key == term:
        return 0
    if key.startswith(term):
        return 1
    if f" {term}" in key:
        return 2
    return 3


def search_places(db: Session, q: str, near: tuple[float, float] | None) -> list[PlaceSearchResult]:
    global _state_bounds
    term = fold(q or "")
    if len(term) < NEIGHBORHOOD_SEARCH_MIN_CHARS:
        return []
    results: list[tuple[tuple, PlaceSearchResult]] = []
    # Longitude encolhe com a latitude: sem isto, no Sul um grau de lng
    # "valeria" mais que no Norte.
    lng_scale = math.cos(math.radians(near[1])) if near is not None else 1.0

    def dist(box: list[float]) -> float:
        """Distância² (graus) do ponto de referência até a CAIXA do lugar — 0
        se ele está dentro: seu estado e sua cidade contam como pertíssimo."""
        if near is None:
            return 0.0
        x, y = near
        dx = max(box[0] - x, 0.0, x - box[2]) * lng_scale
        dy = max(box[1] - y, 0.0, y - box[3])
        return dx * dx + dy * dy

    def add(r: PlaceSearchResult, score: int | None = None) -> None:
        match = _match_score(r.key, term) if score is None else score
        weight = _KIND_WEIGHT[r.kind]
        if near is None:
            results.append(((match, weight, 0.0, r.name), r))
            return
        # Com referência (a localização do usuário): o mais perto primeiro,
        # dentro de três grupos de nome — exato (inclui sigla de UF), casa no
        # começo de uma palavra, casa no meio dela —, pra um "contém" esquisito
        # não subir só por estar perto nem um nome exato sumir por estar longe.
        # Empate de distância (lugares que contêm o usuário): estado, cidade, bairro.
        tier = 0 if match == 0 else 1 if match <= 2 else 2
        results.append(((tier, dist(r.bbox), weight, match, r.name), r))

    # Estados (as 27 UFs): busca pelo nome e pela sigla.
    if _state_bounds is None:
        _state_bounds = place_name_dao.state_bounds(db)
    for lower, uf in STATE_UF.items():
        key = fold(lower)
        box = _state_bounds.get(uf)
        by_uf = term == uf.lower()
        if box and (term in key or by_uf):
            add(PlaceSearchResult(
                kind="state", name=_state_name(lower), key=key, state=uf,
                center=[(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], bbox=list(box),
            ), score=0 if by_uf else None)

    for m in place_name_dao.search_municipalities(db, term, NEIGHBORHOOD_SEARCH_CANDIDATES, near):
        add(PlaceSearchResult(
            kind="city", name=m.name, key=m.key, city=m.name, state=m.state, code=m.id,
            center=[m.center_lng, m.center_lat], bbox=[m.min_lng, m.min_lat, m.max_lng, m.max_lat],
            city_bbox=[m.min_lng, m.min_lat, m.max_lng, m.max_lat],
        ))

    best: dict[tuple[int, str], tuple[int, PlaceName, str, str, list[float]]] = {}
    for p, city, state, *city_box in place_name_dao.search_places(db, term, NEIGHBORHOOD_SEARCH_CANDIDATES, near):
        if p.key == fold(city):
            continue  # distrito-sede com o nome da cidade: o resultado "cidade" já cobre
        rank = _PLACE_PRIORITY.get((p.kind, p.source), 9)
        current = best.get((p.municipality_id, p.key))
        if current is None or rank < current[0]:
            best[(p.municipality_id, p.key)] = (rank, p, city, state, city_box)
    for _, p, city, state, city_box in best.values():
        add(PlaceSearchResult(
            kind=p.kind, name=p.name, key=p.key, city=city, state=state, code=p.municipality_id,
            center=[p.center_lng, p.center_lat], bbox=[p.min_lng, p.min_lat, p.max_lng, p.max_lat],
            city_bbox=list(city_box),
        ))

    results.sort(key=lambda x: x[0])
    return [r for _, r in results[:NEIGHBORHOOD_SEARCH_LIMIT]]


# UF → ponto do rótulo (a malha não muda em tempo de execução).
_state_labels: dict[str, list[float]] = {}


def get_states(db: Session) -> StatesView:
    """As 27 UFs com contorno e estatísticas somadas — o que o painel de
    bairros desenha no zoom de país, no lugar dos municípios. Só o nosso banco;
    todas de uma vez (~270KB de JSON, ~80KB com gzip) — o app guarda."""
    states = place_name_dao.all_states(db)
    now = datetime.now(timezone.utc)
    by_city = neighborhood_dao.stats_by_city(
        db,
        {s.uf for s in states},
        recent_since=now - timedelta(days=NEIGHBORHOOD_RECENT_POSTS_DAYS),
        present_since=now - timedelta(minutes=NEIGHBORHOOD_PRESENCE_WINDOW_MINUTES),
        today=date.today(),
    ) if states else {}
    totals: dict[str, dict[str, int]] = {}
    for (uf, _city), counts in by_city.items():
        acc = totals.setdefault(uf, dict.fromkeys(counts, 0))
        for k, v in counts.items():
            acc[k] += v
    out = []
    for st in states:
        if st.uf not in _state_labels:
            _state_labels[st.uf] = label_point(st.polygons)
        out.append(StateArea(
            uf=st.uf, name=st.name, polygons=st.polygons, center=_state_labels[st.uf],
            bbox=[st.min_lng, st.min_lat, st.max_lng, st.max_lat],
            stats=MunicipalityStats(**totals.get(st.uf, {})),
        ))
    return StatesView(states=out)


def get_state_outline(db: Session, uf: str) -> StateOutline:
    """Contorno de uma UF (tabela `states`, malha do IBGE) — pra destacar o
    estado escolhido na busca."""
    state = place_name_dao.get_state(db, uf)
    if state is None:
        raise HTTPException(status_code=404, detail="Estado não encontrado.")
    return StateOutline(
        uf=state.uf, name=state.name, polygons=state.polygons,
        bbox=[state.min_lng, state.min_lat, state.max_lng, state.max_lat],
    )


# ── Bairro de um ponto, sem provedor externo (presença) ─────────────────

# Município → (quando, bairros do OSM já resolvidos; [] = não resolve aqui).
# Em memória (processo único, ver docstring do módulo) — com várias réplicas
# cada uma tem o seu, o que só custa a primeira leitura em cada.
_locate_cache: dict[int, tuple[float, list[dict]]] = {}

def locate_neighborhood(db: Session, latitude: float, longitude: float) -> tuple[str, Municipality] | None:
    """Bairro onde o ponto cai, pelos polígonos que já temos — sem Nominatim.
    Só responde em cidade cujos limites já estão no cache E são bairros do
    OSM (mesma fonte do reverse do Nominatim, então o nome bate com o resto
    do app: bairro de cadastro, alertas de post importante). Cidade que só
    tem distritos, sem cache, ou ponto num vão entre polígonos → None (quem
    chama cai no Nominatim). Não enfileira nada no Overpass."""
    point = (longitude, latitude)
    mun = next(
        (m for m in municipality_dao.containing_box(db, longitude, latitude) if polygons_contain(m.polygons, point)),
        None,
    )
    if mun is None:
        return None
    hit = _locate_cache.get(mun.id)
    if hit is not None and time.monotonic() - hit[0] < NEIGHBORHOOD_LOCATE_CACHE_SECONDS:
        places = hit[1]
    else:
        # Reler e decodificar os limites do geo_cache custa ~50ms numa cidade
        # grande (Rio: ~1MB de JSON) — guarda já resolvido por alguns minutos.
        raw = _cached(db, mun.name, mun.state)
        places = []
        if raw is not None:
            status, resolved = _resolve(db, raw, mun)
            if status == "ready" and resolved and resolved[0].get("kind") == "neighborhood":
                places = resolved
        _locate_cache[mun.id] = (time.monotonic(), places)
    for p in places:
        west, south, east, north = p["bbox"]
        if west <= longitude <= east and south <= latitude <= north and polygons_contain(p["polygons"], point):
            return p["name"], mun
    return None
