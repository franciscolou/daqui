"""Criptografia em repouso do texto das mensagens (DM e grupo).

O backend cifra antes de gravar e decifra ao ler, então um dump ou backup do
banco sozinho não expõe conversas. Não é ponta a ponta: o servidor guarda a
chave e consegue ler (ver docs/e2ee-mensagens.md para o plano de E2EE).

Formato gravado: `enc1:` + base64url(id da chave [4 bytes] + nonce [12] +
texto cifrado com a tag do AES-GCM). O id da chave permite trocar a chave sem
reescrever tudo de uma vez (as antigas ficam em MESSAGE_ENCRYPTION_OLD_KEYS,
só para leitura). Texto vazio fica vazio, e valor sem o prefixo é lido como
está (linhas anteriores à migração).
"""

import base64
import binascii
import hashlib
import logging
import os
from functools import cache

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy.types import Text, TypeDecorator

from app.core.config import settings

logger = logging.getLogger(__name__)

PREFIX = "enc1:"
_KEY_ID_BYTES = 4
_NONCE_BYTES = 12
# Mostrado no lugar de uma mensagem que não deu para decifrar (chave errada
# ou dado corrompido), em vez de derrubar a conversa inteira.
UNREADABLE_PLACEHOLDER = "🔒 Mensagem indisponível"


def _parse_key(raw: str) -> bytes:
    try:
        key = base64.b64decode(raw.strip(), validate=True)
    except (binascii.Error, ValueError):
        raise RuntimeError("MESSAGE_ENCRYPTION_KEY inválida: use 32 bytes em base64") from None
    if len(key) != 32:
        raise RuntimeError("MESSAGE_ENCRYPTION_KEY inválida: a chave precisa ter 32 bytes")
    return key


def _key_id(key: bytes) -> bytes:
    return hashlib.sha256(key).digest()[:_KEY_ID_BYTES]


@cache
def _keys() -> tuple[bytes, dict[bytes, AESGCM]]:
    """(id da chave atual, {id: cifra}) com a atual e as antigas."""
    if settings.MESSAGE_ENCRYPTION_KEY:
        current = _parse_key(settings.MESSAGE_ENCRYPTION_KEY)
    elif settings.ENVIRONMENT == "production":
        raise RuntimeError("MESSAGE_ENCRYPTION_KEY é obrigatória em produção")
    else:
        # Dev sem chave configurada: derivada do SECRET_KEY, para o ambiente
        # local funcionar sem passo extra.
        current = hashlib.sha256(f"daqui-message-key:{settings.SECRET_KEY}".encode()).digest()
    keys = [current] + [
        _parse_key(raw) for raw in settings.MESSAGE_ENCRYPTION_OLD_KEYS.split(",") if raw.strip()
    ]
    return _key_id(current), {_key_id(k): AESGCM(k) for k in keys}


def ensure_configured() -> None:
    """Falha na subida (e não na primeira mensagem) se a chave faltar ou for inválida."""
    _keys()


def is_current(value: str | None) -> bool:
    """Já está cifrado com a chave atual (nada a fazer numa recifragem)."""
    if not value:
        return True
    if not value.startswith(PREFIX):
        return False
    try:
        blob = base64.urlsafe_b64decode(value[len(PREFIX):])
    except (binascii.Error, ValueError):
        return False
    return blob[:_KEY_ID_BYTES] == _keys()[0]


def encrypt(plaintext: str) -> str:
    if not plaintext:
        return plaintext
    key_id, ciphers = _keys()
    nonce = os.urandom(_NONCE_BYTES)
    sealed = ciphers[key_id].encrypt(nonce, plaintext.encode(), None)
    return PREFIX + base64.urlsafe_b64encode(key_id + nonce + sealed).decode()


def decrypt(value: str, *, strict: bool = False) -> str:
    """Texto puro. Sem `strict`, o que não dá para decifrar vira
    UNREADABLE_PLACEHOLDER; com `strict` (recifragem), levanta ValueError,
    para nunca regravar o aviso no lugar do dado original."""
    if not value or not value.startswith(PREFIX):
        return value
    try:
        blob = base64.urlsafe_b64decode(value[len(PREFIX):])
        key_id = blob[:_KEY_ID_BYTES]
        nonce = blob[_KEY_ID_BYTES:_KEY_ID_BYTES + _NONCE_BYTES]
        cipher = _keys()[1].get(key_id)
        if cipher is None:
            raise ValueError(f"chave desconhecida (id {key_id.hex()})")
        return cipher.decrypt(nonce, blob[_KEY_ID_BYTES + _NONCE_BYTES:], None).decode()
    except (binascii.Error, ValueError, InvalidTag) as exc:
        if strict:
            raise ValueError(f"Mensagem ilegível: {exc}") from exc
        logger.error("Falha ao decifrar mensagem: %r", exc)
        return UNREADABLE_PLACEHOLDER


class EncryptedText(TypeDecorator):
    """Coluna de texto cifrada de forma transparente para o resto do código.

    Consequência: filtro SQL no conteúdo (LIKE, igualdade) não funciona mais,
    porque cada gravação gera um texto cifrado diferente. Busca por conteúdo
    é feita em Python depois de ler (ver daos/message.py::search).
    """

    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return encrypt(value) if value is not None else None

    def process_result_value(self, value, dialect):
        return decrypt(value) if value is not None else None
