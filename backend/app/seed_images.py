"""Fotos temáticas pros seeds (`seed_bulk`, `seed_businesses`).

As fotos vinham do loremflickr (`/800/600/<tag>?lock=N`), que passou a
responder 500 e deixou quase todo post/avatar/capa seedado sem imagem. Agora
vêm do Wikimedia Commons: `seed_images.json` (versionado) guarda, por tag, uma
lista de miniaturas de 960px achadas pela busca do Commons. Elas são baixadas
uma vez pra `backend/seed_media/` (fora do git) e servidas pelo próprio backend
em /api/v1/seed-media (só em development): apontar o app direto pro Commons
falha, porque ele responde 429 a rajadas de miniaturas — um feed já é uma.

    python -m app.seed_images            # baixa as fotos que faltam e troca as URLs velhas no banco
    python -m app.seed_images --refresh  # refaz o seed_images.json (consulta o Commons) e segue igual
"""

import hashlib
import json
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from sqlalchemy import text

from app.core.config import SEED_MEDIA_DIR, settings

POOL_FILE = Path(__file__).with_name("seed_images.json")
PER_TAG = 30
THUMB_WIDTH = 960
USER_AGENT = "daqui-seed/1.0 (seed de dados de desenvolvimento)"

# tag usada pelos seeds → buscas no Commons (em inglês, que tem mais acervo).
TAG_QUERIES: dict[str, list[str]] = {
    "city,landscape": ["Rio de Janeiro skyline", "São Paulo skyline", "Belo Horizonte panorama"],
    "furniture": ["sofa living room", "wooden dining table chairs"],
    "product": ["bicycle parked", "acoustic guitar", "baby stroller", "television set", "microwave oven"],
    "restaurant,food": ["feijoada", "brazilian food plate", "pastel de feira", "restaurant dish"],
    "dog": ["dog portrait", "mixed-breed dog"],
    "cat": ["domestic cat portrait", "cat sitting"],
    "keys": ["house keys keychain", "keys on keychain"],
    "puppy": ["puppy", "puppies playing"],
    "beach,sunset": ["Copacabana beach sunset", "Ipanema sunset", "beach sunset Brazil"],
    "street,rio": ["Rio de Janeiro street", "Santa Teresa Rio de Janeiro street", "Copacabana street"],
    "city": ["São Paulo street", "Avenida Paulista", "Belo Horizonte street"],
    "garden": ["community garden", "urban garden plants"],
    "concert": ["concert stage crowd", "samba concert"],
    "party": ["festa junina", "street party crowd"],
    "beach": ["Copacabana beach", "Ipanema beach"],
    "festival": ["carnival street Rio de Janeiro", "bloco carnaval"],
    "market": ["feira livre", "street market fruit"],
    "neighborhood,people": ["people walking street Rio de Janeiro", "friends picnic park"],
    "neighborhood": ["residential street Rio de Janeiro", "neighborhood square Brazil"],
    "bakery,bread": ["bakery bread display", "pão de queijo", "bakery pastries"],
    "coffee,cafe": ["cappuccino cup", "coffee shop interior", "espresso cup"],
    "dog,petshop": ["dog grooming", "pet shop", "dog bath"],
    "gym,yoga": ["yoga class", "gym weights", "pilates studio"],
    "pharmacy": ["pharmacy shelves", "pharmacy interior"],
    "shop,store": ["clothing store interior", "boutique shop window"],
    "bookstore,books": ["bookstore interior", "bookshop shelves"],
    "bar,beer": ["boteco Rio de Janeiro", "beer glasses bar", "chopp"],
    "salon,beauty": ["hair salon", "barber shop", "manicure"],
    "classroom,school": ["classroom students", "language school class"],
    "market,vegetables": ["vegetables market stall", "fresh vegetables", "grocery store produce"],
    "workshop,tools": ["workshop tools", "electrician at work", "carpenter tools"],
    "apartment,building": ["apartment building Rio de Janeiro", "living room apartment", "residential building São Paulo"],
}

_SKIP = re.compile(r"logo|map|diagram|chart|icon|flag|coat of arms|drawing|svg|plan\b|poster", re.I)
_LOREM = re.compile(r"https?://loremflickr\.com/\d+/\d+/([^?\"]+)\?lock=(\d+)")
# Miniatura do Commons gravada antes do download (aponta pro remoto).
_COMMONS = re.compile(r"https://(?:thumb|upload)\.wikimedia\.org/[^\"\s]+")

_pool: dict[str, list[str]] | None = None
_rng = random.Random(8080)


def _search(query: str) -> list[str]:
    params = {
        "action": "query", "format": "json", "generator": "search", "gsrnamespace": "6",
        "gsrsearch": f"{query} filetype:bitmap", "gsrlimit": "50",
        "prop": "imageinfo", "iiprop": "url|size|mime", "iiurlwidth": str(THUMB_WIDTH),
    }
    req = urllib.request.Request("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params),
                                 headers={"User-Agent": USER_AGENT})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                pages = json.load(resp).get("query", {}).get("pages", {})
            break
        except urllib.error.HTTPError as exc:
            if exc.code != 429 or attempt == 5:
                raise
            time.sleep(int(exc.headers.get("Retry-After") or 0) or 5 * (attempt + 1))
    urls = []
    for page in sorted(pages.values(), key=lambda p: p.get("index", 0)):
        info = (page.get("imageinfo") or [{}])[0]
        w, h = info.get("width", 0), info.get("height", 1)
        if info.get("mime") != "image/jpeg" or w < 1000 or not 1.2 <= w / h <= 2.0:
            continue
        if _SKIP.search(page.get("title", "")) or not info.get("thumburl"):
            continue
        urls.append(info["thumburl"].split("?")[0])
    return urls


def refresh() -> None:
    pool: dict[str, list[str]] = {}
    for tag, queries in TAG_QUERIES.items():
        results = []
        for q in queries:
            results.append(_search(q))
            time.sleep(2)
        # Intercala as buscas, pra tag não ficar só com o resultado da primeira.
        found: list[str] = []
        for i in range(max(map(len, results), default=0)):
            for urls in results:
                if i < len(urls) and urls[i] not in found:
                    found.append(urls[i])
        pool[tag] = found[:PER_TAG]
        print(f"{tag}: {len(pool[tag])}")
    POOL_FILE.write_text(json.dumps(pool, indent=1, ensure_ascii=False) + "\n")


def _local_name(url: str) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:16] + ".jpg"


def _fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            if exc.code != 429 or attempt == 7:
                raise
            time.sleep(int(exc.headers.get("Retry-After") or 0) or 5 * (attempt + 1))
    raise RuntimeError("inalcançável")


def download() -> None:
    """Baixa pro disco as fotos do pool que ainda não estão lá (devagar, uma por vez)."""
    urls = list(dict.fromkeys(u for us in _load().values() for u in us))
    missing = [u for u in urls if not (SEED_MEDIA_DIR / _local_name(u)).exists()]
    for i, url in enumerate(missing, 1):
        try:
            (SEED_MEDIA_DIR / _local_name(url)).write_bytes(_fetch(url))
        except Exception as exc:  # foto que falhou só fica de fora do sorteio
            print(f"falhou: {url} ({exc})")
        if i % 50 == 0:
            print(f"{i}/{len(missing)}")
        time.sleep(0.3)
    print(f"{len(urls) - len(missing)} já estavam no disco, {len(missing)} baixadas")


def _url_for(remote: str) -> str:
    if (SEED_MEDIA_DIR / _local_name(remote)).exists():
        return f"{settings.app_url}/api/v1/seed-media/{_local_name(remote)}"
    return remote


def _load() -> dict[str, list[str]]:
    global _pool
    if _pool is None:
        _pool = json.loads(POOL_FILE.read_text())
    return _pool


def pick(tag: str, n: int | None = None) -> str:
    """URL de uma foto da tag (`n` fixa a escolha; sem ele, sorteia)."""
    pool = _load()
    urls = pool.get(tag) or pool.get(tag.split(",")[0]) or [u for us in pool.values() for u in us]
    return _url_for(urls[n % len(urls)] if n is not None else _rng.choice(urls))


def _replace(value: str) -> str:
    value = _LOREM.sub(lambda m: pick(urllib.parse.unquote(m.group(1)), int(m.group(2))), value)
    return _COMMONS.sub(lambda m: _url_for(m.group(0)), value)


def fix_database() -> None:
    """Troca toda URL do loremflickr (e do Commons já baixada) gravada no banco pela foto local."""
    from app.database import engine

    with engine.begin() as conn:
        cols = conn.execute(text(
            "select table_name, column_name, data_type from information_schema.columns "
            "where table_schema = 'public' and data_type in ('json', 'jsonb', 'character varying', 'text') "
            "and table_name in (select table_name from information_schema.columns "
            "where table_schema = 'public' and column_name = 'id')"
        )).all()
        for table, col, dtype in cols:
            rows = conn.execute(text(f'select id, "{col}"::text from "{table}" '
                                     f'where "{col}"::text like :a or "{col}"::text like :b'),
                                {"a": "%loremflickr.com%", "b": "%wikimedia.org%"}).all()
            if not rows:
                continue
            cast = f"::{dtype}" if dtype in ("json", "jsonb") else ""
            for row_id, value in rows:
                conn.execute(text(f'update "{table}" set "{col}" = cast(:v as text){cast} where id = :id'),
                             {"v": _replace(value), "id": row_id})
            print(f"{table}.{col}: {len(rows)}")


if __name__ == "__main__":
    if "--refresh" in sys.argv:
        refresh()
    download()
    fix_database()
