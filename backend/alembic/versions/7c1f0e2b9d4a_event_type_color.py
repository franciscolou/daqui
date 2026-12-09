"""event type color

Revision ID: 7c1f0e2b9d4a
Revises: 4a8c22c89c37
Create Date: 2026-12-08 18:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "7c1f0e2b9d4a"
down_revision: Union[str, None] = "4a8c22c89c37"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Cópia congelada da paleta/hash do momento desta migration (não importa
# app.core.config/app.core.text: a migration precisa continuar reproduzindo
# exatamente isto mesmo que a paleta do app mude depois).
_COLORS = [
    "#8B5CF6", "#EC4899", "#F97316", "#0EA5E9", "#0D9488", "#16A34A",
    "#D97706", "#6366F1", "#C026D3", "#0891B2", "#65A30D",
]


def _fnv1a(text: str) -> int:
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def upgrade() -> None:
    op.add_column("event_types", sa.Column("color", sa.String(length=7), nullable=True))
    conn = op.get_bind()
    for row_id, key in conn.execute(sa.text("SELECT id, key FROM event_types")).fetchall():
        conn.execute(
            sa.text("UPDATE event_types SET color = :c WHERE id = :i"),
            {"c": _COLORS[_fnv1a(key) % len(_COLORS)], "i": row_id},
        )
    op.alter_column("event_types", "color", nullable=False)


def downgrade() -> None:
    op.drop_column("event_types", "color")
