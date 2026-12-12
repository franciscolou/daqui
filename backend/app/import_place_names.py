"""
Popula o índice de busca `place_names` (ver models/place_name.py) com o que o
IBGE tem no nível de bairro: bairros e subdistritos oficiais do Censo 2022 +
os distritos já importados em `districts`.

Execute: python -m app.import_place_names
           (baixa bairros ~26MB e subdistritos ~240MB do FTP do IBGE)
         python -m app.import_place_names --bairros X.zip --subdistritos Y.zip
           (arquivos já baixados; zip ou .shp)
         python -m app.import_place_names --sem-subdistritos
           (pula o arquivo grande: são só ~640 nomes, em ~54 cidades)
Idempotente (refaz as linhas `source="ibge"`; as do OSM ficam). Requer
`municipalities` e `districts` já populadas (import_municipalities,
import_districts). UMA vez, não em tempo de requisição — só nome, ponto e
caixa de cada lugar, sem polígono.
"""
import argparse
import sys
import tempfile
import zipfile
from pathlib import Path

import httpx
import shapefile
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.config import IBGE_DISTRICTS_DOWNLOAD_TIMEOUT_SECONDS
from app.core.geometry import label_point
from app.core.text import fold
from app.database import SessionLocal
from app.models.district import District
from app.models.municipality import Municipality
from app.models.place_name import PlaceName

_BASE = (
    "https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/"
    "malhas_de_setores_censitarios__divisoes_intramunicipais/censo_2022/"
)
_BAIRROS_URL = _BASE + "bairros/shp/BR/BR_bairros_CD2022.zip"
_SUBDISTRITOS_URL = _BASE + "subdistritos/shp/BR/BR_subdistritos_CD2022.zip"
_USER_AGENT = "Daqui/1.0 (import de nomes de bairros)"
_BATCH = 1000


def _download(url: str, dest: Path) -> Path:
    print(f"Baixando {url.rsplit('/', 1)[-1]}…")
    with httpx.stream(
        "GET", url, headers={"User-Agent": _USER_AGENT},
        timeout=IBGE_DISTRICTS_DOWNLOAD_TIMEOUT_SECONDS, follow_redirects=True,
    ) as r:
        r.raise_for_status()
        with open(dest, "wb") as f:
            for chunk in r.iter_bytes(1 << 20):
                f.write(chunk)
    return dest


def _shp(path: Path, workdir: Path) -> Path:
    if path.suffix.lower() != ".zip":
        return path
    target = workdir / path.stem
    with zipfile.ZipFile(path) as z:
        z.extractall(target)
    return next(target.glob("*.shp"))


def _row(municipality_id: int, name: str, kind: str, shape) -> dict | None:
    points = shape.points
    if len(points) < 3:
        return None
    parts = [*shape.parts, len(points)]
    rings = [[(p[0], p[1]) for p in points[parts[i]:parts[i + 1]]] for i in range(len(parts) - 1)]
    rings = [r for r in rings if len(r) >= 3]
    if not rings:
        return None
    west, south, east, north = shape.bbox
    center = label_point([[r] for r in rings])
    return {
        "municipality_id": municipality_id,
        "name": name.strip(),
        "key": fold(name),
        "kind": kind,
        "source": "ibge",
        "center_lng": center[0], "center_lat": center[1],
        "min_lng": round(west, 5), "min_lat": round(south, 5),
        "max_lng": round(east, 5), "max_lat": round(north, 5),
    }


def _from_shapefile(path: Path, name_field: str, kind: str, known: set[int]) -> list[dict]:
    reader = shapefile.Reader(str(path), encoding="utf-8")
    rows: dict[tuple, dict] = {}
    for sr in reader.iterShapeRecords(fields=["CD_MUN", name_field]):
        mun, name = sr.record["CD_MUN"], (sr.record[name_field] or "").strip()
        if not mun or not name or int(mun) not in known:
            continue
        row = _row(int(mun), name, kind, sr.shape)
        if row:
            # Mesmo nome repetido no município (bairro em duas partes): fica uma linha.
            rows.setdefault((row["municipality_id"], row["key"]), row)
    return list(rows.values())


def _from_districts(db) -> list[dict]:
    return [
        {
            "municipality_id": d.municipality_id,
            "name": d.name,
            "key": fold(d.name),
            "kind": "district",
            "source": "ibge",
            "center_lng": d.center_lng, "center_lat": d.center_lat,
            "min_lng": d.min_lng, "min_lat": d.min_lat, "max_lng": d.max_lng, "max_lat": d.max_lat,
        }
        for d in db.query(District).all()
    ]


def _save(db, rows: list[dict]) -> None:
    for start in range(0, len(rows), _BATCH):
        batch = rows[start:start + _BATCH]
        stmt = pg_insert(PlaceName).values(batch)
        stmt = stmt.on_conflict_do_update(
            constraint="uq_place_names_mun_kind_source_key",
            set_={c: stmt.excluded[c] for c in ("name", "center_lng", "center_lat", "min_lng", "min_lat", "max_lng", "max_lat")},
        )
        db.execute(stmt)
    db.commit()


def import_place_names(bairros: str | None, subdistritos: str | None, skip_subdistricts: bool) -> None:
    db = SessionLocal()
    try:
        known = {mid for (mid,) in db.query(Municipality.id).all()}
        if not known:
            sys.exit("Tabela de municípios vazia — rode antes: python -m app.import_municipalities")
        districts = _from_districts(db)
        if not districts:
            sys.exit("Tabela de distritos vazia — rode antes: python -m app.import_districts")
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            b = Path(bairros) if bairros else _download(_BAIRROS_URL, work / "bairros.zip")
            print("Lendo bairros…")
            rows = _from_shapefile(_shp(b, work), "NM_BAIRRO", "neighborhood", known)
            print(f"  {len(rows)} bairros")
            if not skip_subdistricts:
                s = Path(subdistritos) if subdistritos else _download(_SUBDISTRITOS_URL, work / "subdistritos.zip")
                print("Lendo subdistritos…")
                subs = _from_shapefile(_shp(s, work), "NM_SUBDIST", "subdistrict", known)
                print(f"  {len(subs)} subdistritos")
                rows += subs
        rows += districts
        print(f"  {len(districts)} distritos")
        db.query(PlaceName).filter(PlaceName.source == "ibge").delete()
        _save(db, rows)
        print(f"✓ {len(rows)} nomes indexados.")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--bairros", help="zip ou .shp de bairros do IBGE já baixado")
    parser.add_argument("--subdistritos", help="zip ou .shp de subdistritos do IBGE já baixado")
    parser.add_argument("--sem-subdistritos", action="store_true", help="não importa subdistritos")
    args = parser.parse_args()
    import_place_names(args.bairros, args.subdistritos, args.sem_subdistritos)
