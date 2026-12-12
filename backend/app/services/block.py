from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.daos import block as block_dao
from app.daos import user as user_dao
from app.models.user import User


def hidden_ids(db: Session, user: User) -> set[int]:
    """Autores cujo conteúdo não aparece pra `user` (bloqueio em qualquer
    sentido). Uma query por request — os services filtram em Python."""
    return block_dao.hidden_ids(db, user.id)


def is_blocked_between(db: Session, a: int, b: int) -> bool:
    return a != b and block_dao.exists_between(db, a, b)


def has_blocked(db: Session, blocker: User, target_id: int) -> bool:
    return block_dao.get(db, blocker.id, target_id) is not None


def block(db: Session, user: User, target_id: int) -> None:
    if target_id == user.id:
        raise HTTPException(status_code=400, detail="Você não pode bloquear a si mesmo")
    if not user_dao.get_by_id(db, target_id):
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    if not block_dao.get(db, user.id, target_id):
        block_dao.create(db, user.id, target_id)


def unblock(db: Session, user: User, target_id: int) -> None:
    existing = block_dao.get(db, user.id, target_id)
    if existing:
        block_dao.delete(db, existing)


def list_blocked(db: Session, user: User) -> list[User]:
    return block_dao.list_blocked(db, user.id)
