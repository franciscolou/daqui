"""business accounts (account_type + cnpj)

Revision ID: 7c1e4b2a9d10
Revises: 2d88848d06fb
Create Date: 2026-12-11

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "7c1e4b2a9d10"
down_revision: Union[str, None] = "2d88848d06fb"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("account_type", sa.String(length=20), server_default="personal", nullable=False),
    )
    op.add_column("users", sa.Column("cnpj", sa.String(length=14), nullable=True))
    op.create_index(op.f("ix_users_cnpj"), "users", ["cnpj"], unique=True)


def downgrade() -> None:
    op.drop_index(op.f("ix_users_cnpj"), table_name="users")
    op.drop_column("users", "cnpj")
    op.drop_column("users", "account_type")
