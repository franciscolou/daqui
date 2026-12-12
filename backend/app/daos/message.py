from datetime import datetime, timezone

from sqlalchemy import and_, desc, func, or_, select, update
from sqlalchemy.orm import Session

from app.core.text import fold
from app.models.message import Message


def get_last_per_conversation(db: Session, user_id: int) -> list[Message]:
    # Mais recente primeiro; mantém apenas a primeira mensagem vista por
    # interlocutor. Feito em Python para ser compatível com SQLite
    # (que não possui as funções greatest/least).
    rows = (
        db.query(Message)
        .filter(or_(Message.sender_id == user_id, Message.receiver_id == user_id))
        .order_by(desc(Message.id))
        .all()
    )
    seen: set[int] = set()
    result: list[Message] = []
    for msg in rows:
        other_id = msg.receiver_id if msg.sender_id == user_id else msg.sender_id
        if other_id in seen:
            continue
        seen.add(other_id)
        result.append(msg)
    return result


def search(db: Session, user_id: int, query: str, limit: int = 30) -> list[Message]:
    # Mensagens (enviadas ou recebidas pelo usuário) cujo conteúdo casa com a
    # busca, sem diferenciar acento nem caixa. O conteúdo é cifrado no banco
    # (core/crypto.py), então o filtro não dá para ser em SQL: lê só id e
    # texto das conversas do usuário, mais recentes primeiro, e para no limite.
    needle = fold(query)
    rows = db.execute(
        select(Message.id, Message.content)
        .where(
            or_(Message.sender_id == user_id, Message.receiver_id == user_id),
            Message.content != "",
        )
        .order_by(desc(Message.created_at))
        .execution_options(yield_per=500)
    )
    ids: list[int] = []
    for message_id, content in rows:
        if needle in fold(content):
            ids.append(message_id)
            if len(ids) >= limit:
                break
    rows.close()
    if not ids:
        return []
    found = {m.id: m for m in db.query(Message).filter(Message.id.in_(ids)).all()}
    return [found[i] for i in ids if i in found]


def get_thread(db: Session, user_id: int, other_id: int) -> list[Message]:
    return (
        db.query(Message)
        .filter(
            or_(
                and_(Message.sender_id == user_id, Message.receiver_id == other_id),
                and_(Message.sender_id == other_id, Message.receiver_id == user_id),
            )
        )
        .order_by(Message.created_at)
        .all()
    )


def get_media_thread(db: Session, user_id: int, other_id: int) -> list[Message]:
    """Mídia (foto/vídeo) já compartilhada na conversa, mais recente primeiro —
    alimenta a galeria da tela de info (ver services/message.py::list_media)."""
    return (
        db.query(Message)
        .filter(
            or_(
                and_(Message.sender_id == user_id, Message.receiver_id == other_id),
                and_(Message.sender_id == other_id, Message.receiver_id == user_id),
            ),
            Message.media_url.isnot(None),
        )
        .order_by(desc(Message.created_at))
        .all()
    )


def mark_thread_read(db: Session, messages: list[Message], receiver_id: int) -> bool:
    """Marca como lidas (e entregues) as mensagens recebidas; True se alguma mudou."""
    changed = False
    now = datetime.now(timezone.utc)
    for m in messages:
        if m.receiver_id == receiver_id and not m.read:
            m.read = True
            m.delivered_at = m.delivered_at or now
            changed = True
    db.commit()
    return changed


def mark_delivered(db: Session, receiver_id: int) -> set[int]:
    """Marca como entregue tudo que ainda não tinha chegado a `receiver_id`;
    devolve os remetentes afetados (pra avisar cada um em tempo real)."""
    rows = db.execute(
        update(Message)
        .where(Message.receiver_id == receiver_id, Message.delivered_at.is_(None))
        .values(delivered_at=datetime.now(timezone.utc))
        .returning(Message.sender_id)
    ).all()
    db.commit()
    return {r[0] for r in rows}


def count_unread(db: Session, from_user_id: int, to_user_id: int) -> int:
    return (
        db.query(func.count(Message.id))
        .filter(
            Message.sender_id == from_user_id,
            Message.receiver_id == to_user_id,
            Message.read.is_(False),
        )
        .scalar()
        or 0
    )


def count_unread_total(db: Session, user_id: int) -> int:
    return (
        db.query(func.count(Message.id))
        .filter(Message.receiver_id == user_id, Message.read.is_(False))
        .scalar()
        or 0
    )


def new_received_since(db: Session, user_id: int, since) -> list[Message]:
    return (
        db.query(Message)
        .filter(Message.receiver_id == user_id, Message.created_at > since)
        .order_by(Message.id)
        .all()
    )


def get_by_id(db: Session, message_id: int) -> Message | None:
    return db.query(Message).filter(Message.id == message_id).first()


def create(
    db: Session,
    sender_id: int,
    receiver_id: int,
    content: str,
    shared_post_id: int | None = None,
    reply_to_id: int | None = None,
    shared_comment_id: int | None = None,
    shared_ad_id: int | None = None,
    media_url: str | None = None,
    media_type: str | None = None,
    media: list[dict] | None = None,
) -> Message:
    msg = Message(
        sender_id=sender_id,
        receiver_id=receiver_id,
        content=content,
        media_url=media_url,
        media_type=media_type,
        media=media,
        shared_post_id=shared_post_id,
        shared_comment_id=shared_comment_id,
        reply_to_id=reply_to_id,
        shared_ad_id=shared_ad_id,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)
    return msg
