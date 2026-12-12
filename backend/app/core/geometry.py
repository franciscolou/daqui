"""Geometria plana mínima pros polígonos do painel de bairros (graus, [lng,
lat]) — simplificação, área, ponto-no-polígono e ponto de rótulo. Sem
dependência externa (shapely etc.): o volume é pequeno e o que precisa é só
isto. Usado na montagem dos limites do Overpass (core/geocoding/boundaries.py),
na validação deles (services/neighborhood.py) e nos imports da malha do IBGE
(import_municipalities.py, import_districts.py).

Área em graus² não é área de verdade, mas serve pra comparar polígonos
vizinhos entre si (ex.: quanto do município os bairros cobrem).
"""
from __future__ import annotations

import math
from collections.abc import Sequence

Point = tuple[float, float]  # (lng, lat) — ordem do GeoJSON
Ring = Sequence[Sequence[float]]


def douglas_peucker(points: Sequence[Point], tolerance: float) -> list[Point]:
    """Simplifica uma linha mantendo as pontas. Iterativo (sem recursão) e com
    a distância ao segmento calculada inline — roda sobre milhões de pontos
    no import dos distritos."""
    n = len(points)
    if n < 3:
        return list(points)
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    tol2 = tolerance * tolerance
    while stack:
        start, end = stack.pop()
        ax, ay = points[start]
        bx, by = points[end]
        dx, dy = bx - ax, by - ay
        seg2 = dx * dx + dy * dy
        best, best_i = 0.0, -1
        for i in range(start + 1, end):
            px, py = points[i]
            if seg2 == 0:
                ex, ey = px - ax, py - ay
            else:
                t = ((px - ax) * dx + (py - ay) * dy) / seg2
                t = 0.0 if t < 0 else 1.0 if t > 1 else t
                ex, ey = px - (ax + t * dx), py - (ay + t * dy)
            d = ex * ex + ey * ey
            if d > best:
                best, best_i = d, i
        if best_i != -1 and best > tol2:
            keep[best_i] = True
            stack.append((start, best_i))
            stack.append((best_i, end))
    return [p for p, k in zip(points, keep, strict=True) if k]


def radial_filter(points: Sequence[Point], tolerance: float) -> list[Point]:
    """Descarta vértices a menos de `tolerance` do último mantido (pontas
    sempre ficam). Passo O(n) antes do Douglas-Peucker pra malhas muito densas."""
    if len(points) < 3:
        return list(points)
    tol2 = tolerance * tolerance
    out = [points[0]]
    lx, ly = points[0]
    for p in points[1:-1]:
        if (p[0] - lx) ** 2 + (p[1] - ly) ** 2 >= tol2:
            out.append(p)
            lx, ly = p
    out.append(points[-1])
    return out


def signed_area(ring: Ring) -> float:
    """Positiva no sentido anti-horário."""
    s = 0.0
    for i in range(len(ring)):
        x1, y1 = ring[i - 1]
        x2, y2 = ring[i]
        s += x1 * y2 - x2 * y1
    return s / 2


def ring_area(ring: Ring) -> float:
    return abs(signed_area(ring))


def polygons_area(polygons: Sequence) -> float:
    """MultiPolygon GeoJSON: soma dos anéis externos menos os buracos."""
    return sum(ring_area(p[0]) - sum(ring_area(h) for h in p[1:]) for p in polygons if p)


def ring_contains(ring: Ring, p: Point) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > p[1]) != (yj > p[1]) and p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def polygons_contain(polygons: Sequence, p: Point) -> bool:
    """Ponto dentro de algum polígono do MultiPolygon (e fora dos buracos dele)."""
    for poly in polygons:
        if poly and ring_contains(poly[0], p) and not any(ring_contains(h, p) for h in poly[1:]):
            return True
    return False


def bbox(polygons: Sequence) -> tuple[float, float, float, float]:
    xs = [pt[0] for p in polygons for pt in p[0]]
    ys = [pt[1] for p in polygons for pt in p[0]]
    return min(xs), min(ys), max(xs), max(ys)


def label_point(polygons: Sequence) -> list[float]:
    """Ponto do rótulo dentro do maior polígono: na horizontal que passa pelo
    meio dele, o centro do trecho interno mais largo — o centro do retângulo
    cairia fora em área em forma de "C" ou alongada."""
    outer = max((p[0] for p in polygons), key=ring_area)
    ys = [pt[1] for pt in outer]
    lat = (min(ys) + max(ys)) / 2
    crossings: list[float] = []
    for i in range(len(outer)):
        x1, y1 = outer[i - 1]
        x2, y2 = outer[i]
        if (y1 > lat) != (y2 > lat):
            crossings.append(x1 + (lat - y1) * (x2 - x1) / (y2 - y1))
    crossings.sort()
    segments = list(zip(crossings[0::2], crossings[1::2], strict=False))
    if not segments:
        xs = [pt[0] for pt in outer]
        return [round((min(xs) + max(xs)) / 2, 5), round(lat, 5)]
    a, b = max(segments, key=lambda s: s[1] - s[0])
    return [round((a + b) / 2, 5), round(lat, 5)]


def far_split(ring: Sequence[Point]) -> int:
    """Índice do vértice mais longe do primeiro — onde cortar um anel fechado
    em duas linhas pro Douglas-Peucker (sobre o anel inteiro ele mediria tudo
    contra um ponto só)."""
    x0, y0 = ring[0]
    return max(range(len(ring)), key=lambda i: math.hypot(ring[i][0] - x0, ring[i][1] - y0))
