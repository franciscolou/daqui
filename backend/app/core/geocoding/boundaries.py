"""Limites (polígonos) dos bairros de uma cidade, via Overpass (OSM).

Uma única consulta por cidade traz todas as relações administrativas de
bairro de uma vez (no Rio, ~165 bairros, ~5MB e ~40s de Overpass) — caro
demais pra fazer por requisição, por isso quem chama (services/neighborhood.py)
roda isto em segundo plano e cacheia o resultado já simplificado por meses
em `geo_cache`. Aqui só a parte "provedor": consulta, monta os anéis a partir
das ways soltas da relação e simplifica a geometria pra caber num payload
leve (centenas de KB, não MB).

Simplificação e suavização são feitas por WAY, antes de costurar os anéis:
bairros vizinhos dividem as mesmas ways no OSM, e processar cada trecho uma
vez só (pontas fixas) garante que a fronteira comum saia idêntica dos dois
lados — simplificar o anel inteiro de cada bairro separado fazia as duas
linhas divergirem (contorno "duplo") e deixava quinas em zigue-zague.
"""
from __future__ import annotations

import time
from collections import Counter
from typing import TypedDict

import httpx

from app.core.config import (
    NEIGHBORHOOD_BOUNDARY_SIMPLIFY_DEGREES,
    NEIGHBORHOOD_BOUNDARY_SMOOTH_ITERATIONS,
    OVERPASS_BOUNDARIES_RETRY_BACKOFF_SECONDS,
    OVERPASS_BOUNDARIES_TIMEOUT_SECONDS,
)
from app.core.geometry import douglas_peucker, far_split, ring_contains

from .nominatim import OVERPASS_URL, USER_AGENT

Point = tuple[float, float]  # (lng, lat) — ordem do GeoJSON
Ring = list[Point]


class BoundaryPlace(TypedDict):
    name: str
    # MultiPolygon do GeoJSON: lista de polígonos, cada um [anel externo, *buracos].
    polygons: list[list[list[list[float]]]]
    # Ponto do rótulo (node `label` da relação, ou centro do retângulo).
    center: list[float]  # [lng, lat]
    bbox: list[float]  # [west, south, east, north]
    # Relação marcada como distrito (`border_type=district`), não bairro —
    # comum no nível 9 de cidades pequenas (ver services/neighborhood.py::_resolve).
    district: bool


class CityBoundaries(TypedDict):
    places: list[BoundaryPlace]
    # Sede do município (node `admin_centre` da relação da cidade) — quem
    # usa confere se os "bairros" achados cobrem a cidade de fato (em cidade
    # pequena o OSM costuma ter só os distritos rurais nesse nível, sem a
    # sede; ver services/neighborhood.py). None se a relação não marca.
    seat: list[float] | None  # [lng, lat]


def _query(city: str, state_uf: str) -> dict | None:
    # Cidade dentro do estado (nome de cidade repete entre UFs) → área →
    # bairros (admin_level 9 ou 10, depende da cidade; ver _pick_level).
    query = (
        f"[out:json][timeout:{int(OVERPASS_BOUNDARIES_TIMEOUT_SECONDS)}];"
        f'area["ISO3166-2"="BR-{state_uf}"]->.s;'
        f'rel(area.s)["boundary"="administrative"]["admin_level"="8"]["name"="{_escape(city)}"]->.m;'
        f'node(r.m:"admin_centre");out;'
        f".m map_to_area->.c;"
        f'rel(area.c)["boundary"="administrative"]["admin_level"~"^(9|10)$"]["name"];'
        f"out geom;"
    )
    data = None
    # 1 retry em 429/502/503/504 (servidor do Overpass cheio — comum logo depois de
    # outra consulta pesada); roda em segundo plano, então esperar não trava ninguém.
    for attempt in range(2):
        try:
            resp = httpx.post(
                OVERPASS_URL,
                data={"data": query},
                headers={"User-Agent": USER_AGENT},
                timeout=OVERPASS_BOUNDARIES_TIMEOUT_SECONDS + 10,
            )
            if resp.status_code in (429, 502, 503, 504) and attempt == 0:
                time.sleep(OVERPASS_BOUNDARIES_RETRY_BACKOFF_SECONDS)
                continue
            resp.raise_for_status()
            data = resp.json()
            break
        except (httpx.HTTPError, ValueError):
            return None
    # Overpass devolve 200 com `remark` quando estoura o próprio timeout —
    # resultado parcial, não pode ser tratado como "a cidade não tem bairros".
    if not isinstance(data, dict) or "runtime error" in str(data.get("remark", "")):
        return None
    return data


def _escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"')


def _key(p: Point) -> tuple[float, float]:
    return (round(p[0], 7), round(p[1], 7))


def _stitch(ways: list[Ring]) -> list[Ring]:
    """Junta as ways de uma relação (cada uma um trecho da fronteira, em
    qualquer sentido) em anéis fechados. Anel que não fecha (relação
    quebrada no OSM) é fechado à força se tiver pontos suficientes."""
    pending = [w for w in ways if len(w) >= 2]
    rings: list[Ring] = []
    while pending:
        ring = list(pending.pop())
        while _key(ring[0]) != _key(ring[-1]):
            tail = _key(ring[-1])
            for i, way in enumerate(pending):
                if _key(way[0]) == tail:
                    ring.extend(way[1:])
                elif _key(way[-1]) == tail:
                    ring.extend(reversed(way[:-1]))
                else:
                    continue
                pending.pop(i)
                break
            else:
                break  # não achou continuação
        if len(ring) >= 4:
            if _key(ring[0]) != _key(ring[-1]):
                ring.append(ring[0])
            rings.append(ring)
    return rings


def _chaikin(points: Ring, iterations: int) -> Ring:
    """Corte de cantos de Chaikin: cada segmento vira os pontos a 1/4 e 3/4,
    arredondando as quinas. As pontas ficam fixas (são as junções com as ways
    vizinhas), e o resultado não depende do sentido da way."""
    for _ in range(iterations):
        if len(points) < 3:
            break
        cuts: Ring = []
        for a, b in zip(points, points[1:], strict=False):
            cuts.append((0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]))
            cuts.append((0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]))
        # Sem o 1/4 do primeiro segmento e o 3/4 do último: a ponta original fica.
        points = [points[0], *cuts[1:-1], points[-1]]
    return points


def _smooth_way(way: Ring, tolerance: float) -> Ring:
    if _key(way[0]) == _key(way[-1]) and len(way) > 3:
        # Way que já é um anel sozinha: o DP mediria tudo contra um ponto só
        # — divide no vértice mais distante do início e trata as metades.
        far = far_split(way)
        if far not in (0, len(way) - 1):
            return _smooth_way(way[: far + 1], tolerance)[:-1] + _smooth_way(way[far:], tolerance)
    out = _chaikin(douglas_peucker(way, tolerance), NEIGHBORHOOD_BOUNDARY_SMOOTH_ITERATIONS)
    return [(round(x, 5), round(y, 5)) for x, y in out]


def _member_ways(rel: dict, role: str, tolerance: float, memo: dict[int, Ring]) -> list[Ring]:
    ways = []
    for m in rel.get("members", []):
        if m.get("type") != "way" or (m.get("role") or "outer") != role:
            continue
        geometry = m.get("geometry") or []
        if len(geometry) < 2:
            continue
        ref = m.get("ref")
        if ref not in memo:
            memo[ref] = _smooth_way([(float(pt["lon"]), float(pt["lat"])) for pt in geometry], tolerance)
        ways.append(memo[ref])
    return ways


def _to_place(rel: dict, tolerance: float, memo: dict[int, Ring]) -> BoundaryPlace | None:
    outers = _stitch(_member_ways(rel, "outer", tolerance, memo))
    if not outers:
        return None
    inners = _stitch(_member_ways(rel, "inner", tolerance, memo))
    polygons: list[list[Ring]] = [[outer] for outer in outers]
    for inner in inners:
        for poly in polygons:
            if ring_contains(poly[0], inner[0]):
                poly.append(inner)
                break

    xs = [p[0] for r in outers for p in r]
    ys = [p[1] for r in outers for p in r]
    bbox = [min(xs), min(ys), max(xs), max(ys)]
    label = next(
        (m for m in rel.get("members", []) if m.get("type") == "node" and m.get("role") == "label"),
        None,
    )
    center = (
        [round(float(label["lon"]), 5), round(float(label["lat"]), 5)]
        if label and "lat" in label
        else [round((bbox[0] + bbox[2]) / 2, 5), round((bbox[1] + bbox[3]) / 2, 5)]
    )
    return BoundaryPlace(
        name=str(rel["tags"]["name"]),
        polygons=[[[list(p) for p in ring] for ring in poly] for poly in polygons],
        center=center,
        bbox=bbox,
        district=rel["tags"].get("border_type") == "district",
    )


def _pick_level(rels: list[dict]) -> str | None:
    """Algumas cidades têm os dois níveis (ex.: 9 = regiões que agrupam os
    bairros de nível 10) — desenhar os dois sobreporia polígonos. Fica o
    nível com mais relações, que é o que corresponde a "bairro" ali."""
    counts = Counter(r.get("tags", {}).get("admin_level") for r in rels)
    if not counts:
        return None
    return max(counts.items(), key=lambda kv: (kv[1], kv[0]))[0]


def city_boundaries(city: str, state_uf: str) -> CityBoundaries | None:
    """Polígonos dos bairros de uma cidade + a sede dela. `None` = o Overpass
    falhou (não cachear); `places == []` = respondeu, mas a cidade não tem
    bairros mapeados como limite administrativo no OSM (dá pra cachear, com
    TTL menor)."""
    data = _query(city, state_uf)
    if data is None:
        return None
    seat_node = next((e for e in data.get("elements", []) if e.get("type") == "node" and "lon" in e), None)
    seat = [float(seat_node["lon"]), float(seat_node["lat"])] if seat_node else None
    rels = [e for e in data.get("elements", []) if e.get("type") == "relation" and e.get("tags", {}).get("name")]
    level = _pick_level(rels)
    places: list[BoundaryPlace] = []
    seen: set[str] = set()
    memo: dict[int, Ring] = {}  # way já processada (vizinhos dividem as mesmas)
    for rel in rels:
        if rel["tags"].get("admin_level") != level:
            continue
        place = _to_place(rel, NEIGHBORHOOD_BOUNDARY_SIMPLIFY_DEGREES, memo)
        if place and place["name"].lower() not in seen:
            seen.add(place["name"].lower())
            places.append(place)
    places.sort(key=lambda p: p["name"])
    return {"places": places, "seat": seat}
