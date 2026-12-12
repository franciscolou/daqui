from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.block import UserBlock
from app.models.user import User


def get(db: Session, blocker_id: int, blocked_id: int) -> UserBlock | None:
    return db.scalar(
        select(UserBlock).where(UserBlock.blocker_id == blocker_id, UserBlock.blocked_id == blocked_id)
    )


def create(db: Session, blocker_id: int, blocked_id: int) -> UserBlock:
    block = UserBlock(blocker_id=blocker_id, blocked_id=blocked_id)
    db.add(block)
    db.commit()
    return block


def delete(db: Session, block: UserBlock) -> None:
    db.delete(block)
    db.commit()


def hidden_ids(db: Session, user_id: int) -> set[int]:
    """Usuários com bloqueio em qualquer sentido com `user_id`."""
    rows = db.execute(
        select(UserBlock.blocker_id, UserBlock.blocked_id).where(
            or_(UserBlock.blocker_id == user_id, UserBlock.blocked_id == user_id)
        )
    ).all()
    return {b if a == user_id else a for a, b in rows}


def exists_between(db: Session, a: int, b: int) -> bool:
    return (
        db.scalar(
            select(UserBlock.id).where(
                or_(
                    (UserBlock.blocker_id == a) & (UserBlock.blocked_id == b),
                    (UserBlock.blocker_id == b) & (UserBlock.blocked_id == a),
                )
            )
        )
        is not None
    )


def list_blocked(db: Session, blocker_id: int) -> list[User]:
    return list(
        db.scalars(
            select(User)
            .join(UserBlock, UserBlock.blocked_id == User.id)
            .where(UserBlock.blocker_id == blocker_id)
            .order_by(UserBlock.created_at.desc())
        )
    )
