"""encrypt message content

Cifra o texto já gravado em messages e group_messages (ver core/crypto.py).
Só dados: as colunas continuam Text. Precisa da mesma MESSAGE_ENCRYPTION_KEY
que a API vai usar.

Revision ID: c4f1a9e2d7b3
Revises: b82335cf23c9
Create Date: 2026-12-11 21:10:00.000000

"""
from typing import Sequence, Union

from alembic import op

from app import reencrypt_messages


# revision identifiers, used by Alembic.
revision: str = 'c4f1a9e2d7b3'
down_revision: Union[str, None] = 'b82335cf23c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    reencrypt_messages.run(op.get_bind())


def downgrade() -> None:
    reencrypt_messages.run(op.get_bind(), decrypt=True)
