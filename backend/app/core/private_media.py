"""Fotos e vídeos de conversas (DM e grupo) entregues só por link assinado.

O banco guarda `private:<arquivo>` (core/uploads.py::PRIVATE_REF_PREFIX), e o
cliente nunca recebe isso: os schemas de saída trocam a referência por
`{API}/api/v1/media/<arquivo>?exp=...&sig=...` (`signed_url`), com assinatura
HMAC e validade de MESSAGE_MEDIA_URL_TTL_SECONDS. O endpoint do link
(routers/media.py) confere a assinatura e serve o arquivo do disco ou
redireciona para uma URL pré-assinada curta do bucket privado do R2.

Na volta (o app reenvia a URL ao mandar a mensagem, ou ao encaminhar uma
mídia), `to_ref` reconhece um link nosso com assinatura válida, mesmo
vencido, e devolve a referência. Uma referência crua mandada pelo cliente é
recusada, para ninguém anexar arquivo alheio só sabendo o nome.
"""

import hashlib
import hmac
import re
import time
from contextvars import ContextVar
from typing import Annotated

from pydantic import AfterValidator, PlainSerializer

from app.core.config import (
    MESSAGE_MEDIA_R2_REDIRECT_SECONDS,
    MESSAGE_MEDIA_URL_BUCKET_SECONDS,
    MESSAGE_MEDIA_URL_TTL_SECONDS,
    PRIVATE_UPLOAD_DIR,
    settings,
)
from app.core.uploads import PRIVATE_REF_PREFIX, _r2_client

MEDIA_PATH = "/api/v1/media/"
FILENAME_RE = re.compile(r"^[A-Za-z0-9_-]+\.[a-z0-9]+$")
_SIGNED_RE = re.compile(
    re.escape(MEDIA_PATH) + r"([A-Za-z0-9_-]+\.[a-z0-9]+)\?exp=(\d+)&sig=([A-Za-z0-9_-]+)$"
)

# Host da requisição em andamento (preenchido por um middleware em main.py),
# usado em development — fora dele os links saem sempre do BASE_URL.
request_base_url: ContextVar[str | None] = ContextVar("request_base_url", default=None)


def _secret() -> bytes:
    return hashlib.sha256(f"daqui-media-url:{settings.SECRET_KEY}".encode()).digest()


def _sign(filename: str, exp: int) -> str:
    mac = hmac.new(_secret(), f"{filename}:{exp}".encode(), hashlib.sha256).hexdigest()
    return mac[:32]


def verify(filename: str, exp: int, sig: str, *, check_expiry: bool = True) -> bool:
    if not FILENAME_RE.match(filename):
        return False
    if check_expiry and exp < time.time():
        return False
    return hmac.compare_digest(_sign(filename, exp), sig)


def _base_url() -> str:
    # Em dev o app pode falar com a API por mais de um host (gateway em
    # localhost:8080, uvicorn direto na 8000, 10.0.2.2 no emulador Android),
    # então o link segue o host que o cliente usou. Em produção é a origem
    # pública única — atrás do proxy, o host da requisição seria o interno.
    if settings.ENVIRONMENT == "development":
        base = request_base_url.get() or settings.app_url
    else:
        base = settings.app_url
    return base.rstrip("/")


def signed_url(value: str | None) -> str | None:
    """Referência privada → link assinado. Qualquer outro valor (URL pública
    antiga, mídia de antes desta mudança) passa direto."""
    if not value or not value.startswith(PRIVATE_REF_PREFIX):
        return value
    filename = value[len(PRIVATE_REF_PREFIX):]
    # Expiração arredondada para cima: a mesma URL durante um intervalo
    # inteiro, para o cache de imagem do app funcionar.
    bucket = MESSAGE_MEDIA_URL_BUCKET_SECONDS
    exp = (int(time.time()) + MESSAGE_MEDIA_URL_TTL_SECONDS) // bucket * bucket + bucket
    return f"{_base_url()}{MEDIA_PATH}{filename}?exp={exp}&sig={_sign(filename, exp)}"


def to_ref(value: str | None) -> str | None:
    """URL vinda do cliente → o que se grava no banco (ver docstring do módulo)."""
    if not value:
        return value
    if value.startswith(PRIVATE_REF_PREFIX):
        raise ValueError("URL de mídia inválida")
    match = _SIGNED_RE.search(value)
    if not match:
        return value
    filename, exp, sig = match.group(1), int(match.group(2)), match.group(3)
    if not verify(filename, exp, sig, check_expiry=False):
        raise ValueError("URL de mídia inválida")
    return f"{PRIVATE_REF_PREFIX}{filename}"


def r2_redirect_url(filename: str) -> str | None:
    """URL pré-assinada e curta do bucket privado, ou None sem R2 (disco local)."""
    if not settings.R2_PRIVATE_BUCKET_NAME:
        return None
    return _r2_client().generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.R2_PRIVATE_BUCKET_NAME, "Key": filename},
        ExpiresIn=MESSAGE_MEDIA_R2_REDIRECT_SECONDS,
    )


def local_path(filename: str):
    path = PRIVATE_UPLOAD_DIR / filename
    return path if path.is_file() else None


# Tipos para os schemas: entrada converte link assinado em referência; saída
# troca a referência pelo link assinado só na resposta JSON (no `model_dump()`
# comum continua a referência, que é o que o service grava).
MediaUrlIn = Annotated[str, AfterValidator(to_ref)]
MediaUrlOut = Annotated[str, PlainSerializer(signed_url, return_type=str, when_used="json")]


def ensure_configured() -> None:
    """Em produção com R2, mídia de conversa não pode cair no disco local."""
    if settings.ENVIRONMENT == "production" and settings.R2_BUCKET_NAME and not settings.R2_PRIVATE_BUCKET_NAME:
        raise RuntimeError("R2_PRIVATE_BUCKET_NAME é obrigatório em produção (mídia de conversas)")
