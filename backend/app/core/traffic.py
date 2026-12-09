"""Identificação de origem de requisição — IP do cliente, hash anônimo do IP e
heurística de user-agent de robô. Usado pelo rate limiting (core/rate_limit.py)
e pela validação de cliques/impressões de anúncio (services/ad.py)."""

import hashlib
import re

from fastapi import Request

from app.core.config import settings

# Clientes automatizados conhecidos (crawlers, navegadores headless, libs de
# HTTP). Não pega robô que finge ser navegador — por isso existem também a
# deduplicação e o limite de volume por IP em services/ad.py.
_BOT_UA_RE = re.compile(
    r"bot|crawl|spider|slurp|headless|phantom|selenium|puppeteer|playwright|"
    r"python-requests|python-urllib|aiohttp|httpx|curl|wget|okhttp|go-http-client|"
    r"java/|libwww|scrapy|axios|node-fetch|postman|insomnia|lighthouse|preview",
    re.IGNORECASE,
)


def client_ip(request: Request) -> str:
    """IP do cliente; atrás de proxy/load balancer, o primeiro do
    X-Forwarded-For (o proxy de produção precisa sobrescrever esse header,
    senão o cliente consegue forjá-lo — ver TODO_PROD.md)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def ip_hash(ip: str) -> str:
    """Hash do IP com o SECRET_KEY como sal — dá pra comparar "mesma origem"
    sem guardar o IP em si no banco (LGPD)."""
    return hashlib.sha256(f"{settings.SECRET_KEY}:{ip}".encode()).hexdigest()[:32]


def is_bot_user_agent(user_agent: str | None) -> bool:
    """Sem user-agent nenhum, ou com assinatura de cliente automatizado."""
    return not user_agent or bool(_BOT_UA_RE.search(user_agent))
