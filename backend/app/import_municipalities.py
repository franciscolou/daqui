"""
Importa os contornos dos ~5.570 municípios brasileiros (malha do IBGE) pra
tabela `municipalities` — ver models/municipality.py pro porquê.

Execute: python -m app.import_municipalities  (idempotente — reimportar só
atualiza as linhas; rodar de novo quando o IBGE publicar malha nova, o que
acontece no máximo uma vez por ano)
         python -m app.import_municipalities --so-estados
           (só os contornos das 27 UFs, tabela `states` — ~250KB)

São 3 downloads do IBGE, UMA vez (não em tempo de requisição): a malha do
país inteiro em duas qualidades (~3,5MB e ~12MB) e a lista de nomes (a malha
só traz o código de cada área).
"""
import sys
import time

import httpx
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.config import (
    IBGE_DOWNLOAD_ATTEMPTS,
    IBGE_DOWNLOAD_RETRY_SECONDS,
    IBGE_DOWNLOAD_TIMEOUT_SECONDS,
)
from app.core.geometry import bbox, label_point
from app.core.text import fold
from app.database import SessionLocal
from app.models.municipality import Municipality
from app.models.state import State

_MALHA_URL = "https://servicodados.ibge.gov.br/api/v3/malhas/paises/BR"
_NAMES_URL = "https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado"
_STATES_URL = "https://servicodados.ibge.gov.br/api/v1/localidades/estados"
_USER_AGENT = "Daqui/1.0 (import de malha municipal)"

Ring = list[list[float]]


def _get(url: str, params: dict | None = None):
    # A API do IBGE devolve 5xx (520) de vez em quando: algumas tentativas
    # espaçadas antes de desistir.
    for attempt in range(IBGE_DOWNLOAD_ATTEMPTS):
        try:
            r = httpx.get(
                url,
                params=params,
                headers={"User-Agent": _USER_AGENT},
                timeout=IBGE_DOWNLOAD_TIMEOUT_SECONDS,
                follow_redirects=True,
            )
            r.raise_for_status()
            return r.json()
        except httpx.HTTPError as exc:
            if attempt == IBGE_DOWNLOAD_ATTEMPTS - 1:
                raise
            print(f"  ! {exc.__class__.__name__} do IBGE, tentando de novo…", file=sys.stderr)
            time.sleep(IBGE_DOWNLOAD_RETRY_SECONDS * (attempt + 1))


def _malha(quality: str, level: str = "municipio") -> dict[int, list]:
    """Código IBGE → MultiPolygon (lista de polígonos, cada um [externo, *buracos])."""
    data = _get(
        _MALHA_URL,
        {"formato": "application/vnd.geo+json", "intrarregiao": level, "qualidade": quality},
    )
    out: dict[int, list] = {}
    for feature in data["features"]:
        geometry = feature["geometry"]
        coords = geometry["coordinates"]
        polygons = coords if geometry["type"] == "MultiPolygon" else [coords]
        out[int(feature["properties"]["codarea"])] = [
            [[[round(x, 5), round(y, 5)] for x, y in ring] for ring in polygon] for polygon in polygons
        ]
    return out


def import_municipalities() -> None:
    print("Baixando nomes dos municípios…")
    names = {int(m["municipio-id"]): (m["municipio-nome"], m["UF-sigla"]) for m in _get(_NAMES_URL)}
    print("Baixando malha (qualidade mínima)…")
    low = _malha("minima")
    print("Baixando malha (qualidade intermediária)…")
    full = _malha("intermediaria")

    rows = []
    for code, polygons in full.items():
        if code not in names:
            print(f"  ! código {code} sem nome na lista do IBGE, pulando", file=sys.stderr)
            continue
        name, state = names[code]
        west, south, east, north = bbox(polygons)
        center = label_point(polygons)
        rows.append({
            "id": code,
            "name": name,
            "state": state,
            "key": fold(name),
            "min_lng": west,
            "min_lat": south,
            "max_lng": east,
            "max_lat": north,
            "center_lng": center[0],
            "center_lat": center[1],
            "polygons": polygons,
            "polygons_low": low.get(code) or polygons,
        })

    db = SessionLocal()
    try:
        for start in range(0, len(rows), 500):
            batch = rows[start:start + 500]
            stmt = pg_insert(Municipality).values(batch)
            stmt = stmt.on_conflict_do_update(
                index_elements=[Municipality.id],
                set_={c: stmt.excluded[c] for c in batch[0] if c != "id"},
            )
            db.execute(stmt)
        db.commit()
    finally:
        db.close()
    print(f"✓ {len(rows)} municípios importados.")


def import_states() -> None:
    print("Baixando contornos dos estados…")
    names = {int(e["id"]): (e["sigla"], e["nome"]) for e in _get(_STATES_URL)}
    rows = []
    for code, polygons in _malha("intermediaria", "UF").items():
        if code not in names:
            continue
        uf, name = names[code]
        west, south, east, north = bbox(polygons)
        rows.append({
            "uf": uf, "code": code, "name": name, "polygons": polygons,
            "min_lng": west, "min_lat": south, "max_lng": east, "max_lat": north,
        })
    db = SessionLocal()
    try:
        stmt = pg_insert(State).values(rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=[State.uf], set_={c: stmt.excluded[c] for c in rows[0] if c != "uf"},
        )
        db.execute(stmt)
        db.commit()
    finally:
        db.close()
    print(f"✓ {len(rows)} estados importados.")


if __name__ == "__main__":
    if "--so-estados" not in sys.argv:
        import_municipalities()
    import_states()
