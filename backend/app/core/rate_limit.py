"""Rate limiting em memória (janela deslizante) por escopo de ação.

Mesma premissa de processo único dos outros registros em memória (ver
CLAUDE.md, "Estado em memória de processo único"): com várias réplicas, cada
uma conta só o que passou por ela — o limite efetivo multiplica pelo número
de réplicas. Produção com réplicas: trocar `_hits` por Redis (INCR + EXPIRE
ou sorted set por chave).

Uso nas rotas: `dependencies=[rate_limit("posts.create")]`. Os limites ficam em
`core/config.py::RATE_LIMITS`. Estourou → 429 com corpo
`{"detail": <mensagem amigável>, "scope": ..., "retry_after": <segundos>}` e
header `Retry-After` — o app usa `scope`/`retry_after` pra mostrar um aviso
com contagem regressiva adaptado à ação (ver frontend/lib/rateLimit.ts).
"""

import math
import threading
import time
from collections import deque
from collections.abc import Callable

from fastapi import Depends, Request
from jose import JWTError

from app.core.config import RATE_LIMITS
from app.core.security import decode_token
from app.core.traffic import client_ip


class RateLimitExceeded(Exception):
    def __init__(self, scope: str, retry_after: int):
        self.scope = scope
        self.retry_after = retry_after


# Mensagem por escopo; o app tem as próprias traduções por `scope` e só cai
# nesta quando não conhece o escopo.
_MESSAGES = {
    "auth.login": "Muitas tentativas de login.",
    "auth.signup": "Muitos cadastros a partir desta rede.",
    "auth.email": "Muitos e-mails solicitados.",
    "posts.create": "Você publicou muitas vezes em pouco tempo.",
    "comments.create": "Você comentou muitas vezes em pouco tempo.",
    "messages.send": "Você enviou muitas mensagens em pouco tempo.",
    "reactions": "Muitas curtidas/reposts em pouco tempo.",
    "reports.create": "Você enviou muitas denúncias em pouco tempo.",
    "support.create": "Você abriu muitos chamados em pouco tempo.",
    "search": "Muitas buscas em pouco tempo.",
    "geo": "Muitas buscas de endereço em pouco tempo.",
    "uploads": "Muitos envios de arquivo em pouco tempo.",
    "ads.checkout": "Muitas tentativas de contratação em pouco tempo.",
}

_lock = threading.Lock()
_hits: dict[str, deque[float]] = {}


def friendly_message(scope: str, retry_after: int) -> str:
    base = _MESSAGES.get(scope, "Muitas requisições em pouco tempo.")
    wait = f"{retry_after} s" if retry_after < 60 else f"{math.ceil(retry_after / 60)} min"
    return f"{base} Tente de novo em {wait}."


def check(key: str, limit: int, window_seconds: int) -> int | None:
    """Registra uma tentativa; devolve None se permitida, ou quantos segundos
    faltam pra liberar se o limite estourou (a tentativa negada não conta)."""
    now = time.monotonic()
    with _lock:
        hits = _hits.setdefault(key, deque())
        while hits and now - hits[0] >= window_seconds:
            hits.popleft()
        if len(hits) >= limit:
            return max(1, math.ceil(window_seconds - (now - hits[0])))
        hits.append(now)
        # Limpeza oportunista: chaves vazias não ficam acumulando.
        if len(_hits) > 50_000:
            for k in [k for k, v in _hits.items() if not v]:
                del _hits[k]
        return None


def _identity(request: Request) -> str:
    """Usuário logado quando há token válido (limite por conta, não por rede —
    vizinhos atrás do mesmo NAT não se atrapalham); senão, o IP."""
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        try:
            return f"u:{decode_token(auth[7:])}"
        except (JWTError, ValueError):
            pass
    return f"ip:{client_ip(request)}"


def rate_limit(scope: str, *, per_ip: bool = False):
    """Dependência de rota. `per_ip=True` força a chave por IP mesmo com
    usuário logado (ex.: login/cadastro, onde ainda não há conta)."""
    limit, window = RATE_LIMITS[scope]

    def dependency(request: Request) -> None:
        who = f"ip:{client_ip(request)}" if per_ip else _identity(request)
        retry_after = check(f"{scope}|{who}", limit, window)
        if retry_after is not None:
            raise RateLimitExceeded(scope, retry_after)

    return Depends(dependency)


def rate_limit_on_demand(scope: str, *, per_ip: bool = False):
    """Como `rate_limit`, mas não conta nada sozinha: injeta uma função
    `charge()` que o service chama só quando de fato vai gastar o recurso
    protegido. Usado no geo — o limite existe pra proteger a cota do
    provedor externo, então um acerto de cache (`geo_cache`) não deve contar;
    senão andar pelo mapa (que reverse-geocoda o centro a cada pan) esgota o
    limite com requisições que nem chegam ao Nominatim/HERE."""
    limit, window = RATE_LIMITS[scope]

    def dependency(request: Request) -> Callable[[], None]:
        who = f"ip:{client_ip(request)}" if per_ip else _identity(request)

        def charge() -> None:
            retry_after = check(f"{scope}|{who}", limit, window)
            if retry_after is not None:
                raise RateLimitExceeded(scope, retry_after)

        return charge

    return Depends(dependency)


def reset() -> None:
    """Zera todos os contadores (testes)."""
    with _lock:
        _hits.clear()
