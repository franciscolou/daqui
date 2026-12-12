"""Cifra (ou recifra) o texto das mensagens com a chave atual.

Usado pela migration que ligou a criptografia (linhas antigas em texto puro)
e para trocar de chave: mova a chave atual para MESSAGE_ENCRYPTION_OLD_KEYS,
ponha a nova em MESSAGE_ENCRYPTION_KEY e rode
`.venv/bin/python -m app.reencrypt_messages`. Idempotente: pula o que já
está com a chave atual. Depois de rodar, a chave antiga pode sair da lista.
"""

import logging

from sqlalchemy import Connection, text

from app.core import crypto

logger = logging.getLogger(__name__)

TABLES = ("messages", "group_messages")
_BATCH = 1000


def run(conn: Connection, *, decrypt: bool = False) -> int:
    """Reescreve o conteúdo das duas tabelas; `decrypt=True` volta tudo para
    texto puro (downgrade da migration). Devolve quantas linhas mudaram."""
    changed = 0
    for table in TABLES:
        last_id = 0
        while True:
            rows = conn.execute(
                text(f"SELECT id, content FROM {table} WHERE id > :last AND content <> '' ORDER BY id LIMIT :n"),
                {"last": last_id, "n": _BATCH},
            ).all()
            if not rows:
                break
            last_id = rows[-1][0]
            updates = []
            for row_id, stored in rows:
                if not decrypt and crypto.is_current(stored):
                    continue
                if decrypt and not stored.startswith(crypto.PREFIX):
                    continue
                try:
                    plain = crypto.decrypt(stored, strict=True)
                except ValueError:
                    # Chave antiga fora da lista: deixa como está em vez de
                    # destruir o dado, e avisa.
                    logger.warning("%s.id=%s não pôde ser decifrada, mantida como está", table, row_id)
                    continue
                updates.append({"id": row_id, "content": plain if decrypt else crypto.encrypt(plain)})
            if updates:
                conn.execute(text(f"UPDATE {table} SET content = :content WHERE id = :id"), updates)
                changed += len(updates)
    return changed


if __name__ == "__main__":
    from app.database import engine

    with engine.begin() as conn:
        print(f"{run(conn)} mensagens recifradas com a chave atual")
