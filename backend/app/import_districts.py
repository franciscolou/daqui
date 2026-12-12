"""
Importa os distritos dos municípios brasileiros (malha do Censo 2022 do IBGE)
pra tabela `districts` — ver models/district.py pro porquê.

Execute: python -m app.import_districts            (baixa o arquivo, ~226MB)
         python -m app.import_districts --file X   (zip ou .shp já baixado)
Idempotente — reimportar só atualiza as linhas. Requer a tabela
`municipalities` já populada (python -m app.import_municipalities).

UMA vez, não em tempo de requisição. O arquivo vem em resolução total (~21
milhões de pontos); a geometria é simplificada aqui (`DISTRICTS_SIMPLIFY_DEGREES`)
preservando a topologia dentro de cada município: os anéis são cortados nos
vértices onde muda o conjunto de distritos que passa por eles, e cada trecho
é simplificado num sentido canônico — então a fronteira entre dois distritos
vizinhos sai idêntica dos dois lados (simplificar cada polígono separado
deixaria duas linhas quase iguais, o contorno "duplo").
"""
import argparse
import sys
import tempfile
import zipfile
from pathlib import Path

import httpx
import shapefile
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.config import (
    DISTRICTS_SIMPLIFY_DEGREES,
    IBGE_DISTRICTS_DOWNLOAD_TIMEOUT_SECONDS,
)
from app.core.geometry import (
    bbox,
    douglas_peucker,
    far_split,
    label_point,
    radial_filter,
    ring_contains,
    signed_area,
)
from app.database import SessionLocal
from app.models.district import District
from app.models.municipality import Municipality

_URL = (
    "https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/"
    "malhas_de_setores_censitarios__divisoes_intramunicipais/censo_2022/"
    "distritos/shp/BR/BR_distritos_CD2022.zip"
)
_USER_AGENT = "Daqui/1.0 (import de malha de distritos)"
# Distrito-sede: os 2 últimos dígitos do código do distrito.
_SEAT_SUFFIX = "05"
_BATCH = 400

Point = tuple[float, float]


def _key(p: Point) -> tuple[float, float]:
    return (round(p[0], 7), round(p[1], 7))


def _download(dest: Path) -> Path:
    print("Baixando a malha de distritos do IBGE (~226MB)…")
    with httpx.stream(
        "GET", _URL, headers={"User-Agent": _USER_AGENT},
        timeout=IBGE_DISTRICTS_DOWNLOAD_TIMEOUT_SECONDS, follow_redirects=True,
    ) as r:
        r.raise_for_status()
        with open(dest, "wb") as f:
            for chunk in r.iter_bytes(1 << 20):
                f.write(chunk)
    return dest


def _shp_path(path: Path, workdir: Path) -> Path:
    if path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path) as z:
            z.extractall(workdir)
        return next(workdir.glob("*.shp"))
    return path


def _simplify_line(points: list[Point], tolerance: float) -> list[Point]:
    """Mesmo resultado nos dois sentidos: simplifica sempre a partir da ponta
    "menor" e desvira depois."""
    flip = _key(points[-1]) < _key(points[0])
    line = points[::-1] if flip else points
    out = douglas_peucker(radial_filter(line, tolerance / 2), tolerance)
    return out[::-1] if flip else out


def _simplify_loop(points: list[Point], tolerance: float) -> list[Point]:
    """Anel sem junção nenhuma (ilha, ou distrito encravado em outro): começa
    no menor vértice e anda em sentido fixo — o furo no vizinho, que é o
    mesmo anel ao contrário, sai igual."""
    start = min(range(len(points)), key=lambda i: _key(points[i]))
    loop = points[start:] + points[:start]
    ccw = signed_area(loop) > 0
    if not ccw:
        loop = [loop[0], *loop[:0:-1]]
    far = far_split(loop)
    if far == 0:
        return loop
    out = _simplify_line(loop[: far + 1], tolerance)[:-1] + _simplify_line([*loop[far:], loop[0]], tolerance)[:-1]
    return out if ccw else [out[0], *out[:0:-1]]


def _simplify_ring(ring: list[Point], masks: dict, tolerance: float) -> list[Point]:
    pts = ring[:-1] if _key(ring[0]) == _key(ring[-1]) else ring
    n = len(pts)
    if n < 3:
        return []
    m = [masks[_key(p)] for p in pts]
    breaks = [i for i in range(n) if m[i] != m[i - 1] or m[i] != m[(i + 1) % n]]
    if len(breaks) < 2:
        out = _simplify_loop(pts, tolerance)
    else:
        out = []
        for k, b in enumerate(breaks):
            e = breaks[(k + 1) % len(breaks)]
            seg = pts[b:e + 1] if e > b else pts[b:] + pts[:e + 1]
            out.extend(_simplify_line(seg, tolerance)[:-1])
    if len(out) < 3:
        return []
    out = [(round(x, 5), round(y, 5)) for x, y in out]
    return [*out, out[0]]


def _municipality_districts(group: list[tuple[str, str, shapefile.Shape]], tolerance: float) -> list[dict]:
    """Distritos de UM município, com a topologia entre eles preservada."""
    rings_by_district: list[list[list[Point]]] = []
    masks: dict[tuple[float, float], int] = {}
    for idx, (_, _, shape) in enumerate(group):
        parts = [*shape.parts, len(shape.points)]
        rings = [[(p[0], p[1]) for p in shape.points[parts[i]:parts[i + 1]]] for i in range(len(parts) - 1)]
        rings_by_district.append(rings)
        bit = 1 << idx
        for ring in rings:
            for p in ring:
                k = _key(p)
                masks[k] = masks.get(k, 0) | bit

    out = []
    for (code, name, _), rings in zip(group, rings_by_district, strict=True):
        polygons = _assemble(rings, masks, tolerance)
        if not polygons:
            # Distrito minúsculo que sumiu na simplificação: tolerância bem
            # menor, sem amarrar com os vizinhos (é raro e é pequeno).
            polygons = _assemble(rings, None, tolerance / 20)
        if not polygons:
            print(f"  ! distrito {code} ({name}) sem geometria utilizável, pulando", file=sys.stderr)
            continue
        west, south, east, north = bbox(polygons)
        center = label_point(polygons)
        out.append({
            "id": int(code),
            "municipality_id": int(code[:7]),
            "name": name,
            "is_seat": code.endswith(_SEAT_SUFFIX),
            "min_lng": west, "min_lat": south, "max_lng": east, "max_lat": north,
            "center_lng": center[0], "center_lat": center[1],
            "polygons": polygons,
        })
    return out


def _assemble(rings: list[list[Point]], masks: dict | None, tolerance: float) -> list:
    """Anéis do shapefile (externos no sentido horário, buracos no anti-horário)
    → MultiPolygon GeoJSON simplificado, cada buraco no externo que o contém."""
    outers: list[list] = []
    holes: list[list[Point]] = []
    for ring in rings:
        is_outer = signed_area(ring) < 0
        if masks is None:
            pts = ring[:-1] if _key(ring[0]) == _key(ring[-1]) else ring
            simple = douglas_peucker(radial_filter(pts, tolerance / 2), tolerance) if len(pts) >= 3 else []
            simple = [(round(x, 5), round(y, 5)) for x, y in simple]
            simple = [*simple, simple[0]] if len(simple) >= 3 else []
        else:
            simple = _simplify_ring(ring, masks, tolerance)
        if not simple:
            continue
        if is_outer:
            outers.append([simple])
        else:
            holes.append(simple)
    for hole in holes:
        for poly in outers:
            if ring_contains(poly[0], hole[0]):
                poly.append(hole)
                break
    return [[[list(p) for p in ring] for ring in poly] for poly in outers]


def _flush(db, rows: list[dict]) -> None:
    if not rows:
        return
    stmt = pg_insert(District).values(rows)
    stmt = stmt.on_conflict_do_update(
        index_elements=[District.id],
        set_={c: stmt.excluded[c] for c in rows[0] if c != "id"},
    )
    db.execute(stmt)
    db.commit()


def import_districts(file: str | None = None) -> None:
    db = SessionLocal()
    try:
        known = {mid for (mid,) in db.query(Municipality.id).all()}
        if not known:
            sys.exit("Tabela de municípios vazia — rode antes: python -m app.import_municipalities")
        with tempfile.TemporaryDirectory() as tmp:
            workdir = Path(tmp)
            source = Path(file) if file else _download(workdir / "distritos.zip")
            reader = shapefile.Reader(str(_shp_path(source, workdir)), encoding="utf-8")
            print(f"Processando {len(reader)} distritos…")
            pending: list[dict] = []
            total = skipped = 0
            group: list = []
            current = None
            last_uf = None

            def close_group() -> None:
                nonlocal total, skipped
                if not group:
                    return
                if int(current) not in known:
                    skipped += len(group)
                    return
                pending.extend(_municipality_districts(group, DISTRICTS_SIMPLIFY_DEGREES))
                if len(pending) >= _BATCH:
                    total += len(pending)
                    _flush(db, pending)
                    pending.clear()

            # O arquivo vem agrupado por município (e por UF): um município
            # por vez na memória, nunca os 21 milhões de pontos juntos.
            for sr in reader.iterShapeRecords(fields=["CD_MUN", "CD_DIST", "NM_DIST", "NM_UF"]):
                rec = sr.record
                mun = rec["CD_MUN"]
                if not mun or not rec["CD_DIST"]:
                    continue  # área sem município (espelho d'água)
                if mun != current:
                    close_group()
                    group = []
                    current = mun
                    if rec["NM_UF"] != last_uf:
                        last_uf = rec["NM_UF"]
                        print(f"  {last_uf}…")
                group.append((rec["CD_DIST"], rec["NM_DIST"], sr.shape))
            close_group()
            total += len(pending)
            _flush(db, pending)
        print(f"✓ {total} distritos importados." + (f" ({skipped} de municípios desconhecidos pulados)" if skipped else ""))
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--file", help="zip ou .shp do IBGE já baixado (senão, baixa)")
    import_districts(parser.parse_args().file)
