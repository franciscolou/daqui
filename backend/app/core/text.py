"""Normalização de texto pra busca/unicidade sem acento nem caixa.

`fold()` (Python) e `sql_fold()` (SQL) produzem a MESMA forma, então dá pra
comparar um termo digitado com uma coluna do banco sem depender da extensão
`unaccent` do Postgres (nem sempre disponível em banco gerenciado).
"""

import unicodedata

from sqlalchemy import func
from sqlalchemy.sql.elements import ColumnElement

# Acentos do português (e os mais comuns de nomes estrangeiros) → letra base.
_ACCENTED = "áàâãäåéèêëíìîïóòôõöúùûüçñý"
_PLAIN = "aaaaaaeeeeiiiiooooouuuucny"


def fold(text: str) -> str:
    """Minúsculas, sem acento e com espaços colapsados ("  Música  Ao Vivo" → "musica ao vivo")."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    stripped = "".join(c for c in decomposed if not unicodedata.combining(c))
    return " ".join(stripped.split())


def sql_fold(column) -> ColumnElement:
    """Equivalente SQL de `fold()` (sem o colapso de espaços, irrelevante pra LIKE)."""
    return func.translate(func.lower(column), _ACCENTED, _PLAIN)


def stable_hash(text: str) -> int:
    """FNV-1a 32 bits sobre os bytes UTF-8 — estável entre execuções (ao
    contrário de `hash()`), e trivial de reproduzir no frontend
    (constants/config.ts::eventTypeColor), que precisa prever a cor de uma
    tag nova antes de ela existir."""
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def like_pattern(term: str) -> str:
    """Padrão `%termo%` com os curingas do LIKE escapados (usar com escape="\\\\")."""
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"
