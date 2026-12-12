from sqlalchemy import case, desc, func
from sqlalchemy.orm import Session

from app.models.group import (
    Group,
    GroupJoinRequest,
    GroupMember,
    GroupMessage,
    GroupPrivacy,
    GroupRole,
)

# Ordena membros: dono, depois admins, depois membros comuns.
_ROLE_RANK = case(
    (GroupMember.role == GroupRole.OWNER, 0),
    (GroupMember.role == GroupRole.ADMIN, 1),
    else_=2,
)


# ── Grupos ────────────────────────────────────────────────────────────
def create_group(
    db: Session,
    *,
    name: str,
    description: str,
    privacy: GroupPrivacy,
    avatar_url: str | None,
    owner_id: int,
    neighborhood: str,
) -> Group:
    group = Group(
        name=name,
        description=description,
        privacy=privacy,
        avatar_url=avatar_url,
        owner_id=owner_id,
        neighborhood=neighborhood,
        members_count=0,
    )
    db.add(group)
    db.flush()  # garante group.id antes de inserir o dono como membro
    db.add(GroupMember(group_id=group.id, user_id=owner_id, role=GroupRole.OWNER))
    group.members_count = 1
    db.commit()
    db.refresh(group)
    return group


def get_by_id(db: Session, group_id: int) -> Group | None:
    return db.get(Group, group_id)


def get_by_public_id(db: Session, public_id: str) -> Group | None:
    return db.query(Group).filter(Group.public_id == public_id).first()


def update_group(db: Session, group: Group, data: dict) -> Group:
    for field, value in data.items():
        setattr(group, field, value)
    db.commit()
    db.refresh(group)
    return group


def delete_group(db: Session, group: Group) -> None:
    db.query(GroupMessage).filter(GroupMessage.group_id == group.id).delete()
    db.delete(group)  # cascade remove os membros
    db.commit()


def list_user_groups(db: Session, user_id: int) -> list[Group]:
    return (
        db.query(Group)
        .join(GroupMember, GroupMember.group_id == Group.id)
        .filter(GroupMember.user_id == user_id)
        .all()
    )


def list_co_member_ids(db: Session, user_id: int) -> set[int]:
    """Ids de usuários que compartilham pelo menos um grupo com `user_id`
    (exclui ele mesmo) — sinal de proximidade social usado no ranking do
    feed (ver services/post.py::_build_personalization_signals), já que o
    app não tem conceito de "seguir"."""
    member_group_ids = db.query(GroupMember.group_id).filter(GroupMember.user_id == user_id)
    rows = (
        db.query(GroupMember.user_id)
        .filter(GroupMember.group_id.in_(member_group_ids), GroupMember.user_id != user_id)
        .distinct()
        .all()
    )
    return {r[0] for r in rows}


def discover_open(
    db: Session, query: str, user_id: int, neighborhood: str, limit: int = 30
) -> list[Group]:
    # Grupos visíveis no Descobrir (public ou request, nunca closed) do bairro
    # do usuário, que casam com a busca e dos quais ele ainda não participa
    # (só é possível entrar em grupos do próprio bairro).
    member_group_ids = db.query(GroupMember.group_id).filter(
        GroupMember.user_id == user_id
    )
    q = db.query(Group).filter(
        Group.privacy.in_([GroupPrivacy.PUBLIC, GroupPrivacy.REQUEST]),
        Group.neighborhood == neighborhood,
        Group.id.notin_(member_group_ids),
    )
    query = query.strip()
    if query:
        q = q.filter(Group.name.ilike(f"%{query}%"))
    return q.order_by(desc(Group.members_count)).limit(limit).all()


# ── Membros ───────────────────────────────────────────────────────────
def get_membership(db: Session, group_id: int, user_id: int) -> GroupMember | None:
    return (
        db.query(GroupMember)
        .filter(GroupMember.group_id == group_id, GroupMember.user_id == user_id)
        .first()
    )


def list_members(db: Session, group_id: int) -> list[GroupMember]:
    return (
        db.query(GroupMember)
        .filter(GroupMember.group_id == group_id)
        .order_by(_ROLE_RANK, GroupMember.joined_at)
        .all()
    )


def add_member(db: Session, group_id: int, user_id: int, role: GroupRole = GroupRole.MEMBER) -> GroupMember:
    member = GroupMember(group_id=group_id, user_id=user_id, role=role)
    db.add(member)
    group = db.get(Group, group_id)
    if group:
        group.members_count += 1
    db.commit()
    db.refresh(member)
    return member


def remove_member(db: Session, member: GroupMember) -> None:
    group = db.get(Group, member.group_id)
    db.delete(member)
    if group:
        group.members_count = max(0, group.members_count - 1)
    db.commit()


def set_role(db: Session, member: GroupMember, role: GroupRole) -> GroupMember:
    member.role = role
    db.commit()
    db.refresh(member)
    return member


# ── Solicitações de entrada (privacy="request") ──────────────────────
def get_join_request(db: Session, group_id: int, user_id: int) -> GroupJoinRequest | None:
    return (
        db.query(GroupJoinRequest)
        .filter(GroupJoinRequest.group_id == group_id, GroupJoinRequest.user_id == user_id)
        .first()
    )


def list_join_requests(db: Session, group_id: int) -> list[GroupJoinRequest]:
    return (
        db.query(GroupJoinRequest)
        .filter(GroupJoinRequest.group_id == group_id)
        .order_by(GroupJoinRequest.created_at)
        .all()
    )


def create_join_request(db: Session, group_id: int, user_id: int) -> GroupJoinRequest:
    request = GroupJoinRequest(group_id=group_id, user_id=user_id)
    db.add(request)
    db.commit()
    db.refresh(request)
    return request


def delete_join_request(db: Session, request: GroupJoinRequest) -> None:
    db.delete(request)
    db.commit()


# ── Mensagens ─────────────────────────────────────────────────────────
def get_message_by_id(db: Session, message_id: int) -> GroupMessage | None:
    return db.query(GroupMessage).filter(GroupMessage.id == message_id).first()


def create_message(
    db: Session,
    group_id: int,
    sender_id: int,
    content: str,
    reply_to_id: int | None = None,
    media_url: str | None = None,
    media_type: str | None = None,
    media: list[dict] | None = None,
) -> GroupMessage:
    msg = GroupMessage(
        group_id=group_id,
        sender_id=sender_id,
        content=content,
        reply_to_id=reply_to_id,
        media_url=media_url,
        media_type=media_type,
        media=media,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)
    return msg


def get_media_messages(db: Session, group_id: int) -> list[GroupMessage]:
    """Mídia (foto/vídeo) já compartilhada no grupo, mais recente primeiro —
    alimenta a galeria da tela de info (ver services/group.py::list_media)."""
    return (
        db.query(GroupMessage)
        .filter(GroupMessage.group_id == group_id, GroupMessage.media_url.isnot(None))
        .order_by(desc(GroupMessage.created_at))
        .all()
    )


def get_messages(db: Session, group_id: int) -> list[GroupMessage]:
    return (
        db.query(GroupMessage)
        .filter(GroupMessage.group_id == group_id)
        .order_by(GroupMessage.created_at)
        .all()
    )


def last_message(db: Session, group_id: int) -> GroupMessage | None:
    return (
        db.query(GroupMessage)
        .filter(GroupMessage.group_id == group_id)
        .order_by(desc(GroupMessage.id))
        .first()
    )


def count_unread(db: Session, group_id: int, user_id: int, last_read_id: int | None) -> int:
    return (
        db.query(func.count(GroupMessage.id))
        .filter(
            GroupMessage.group_id == group_id,
            GroupMessage.sender_id != user_id,
            GroupMessage.id > (last_read_id or 0),
        )
        .scalar()
        or 0
    )


def mark_read(db: Session, member: GroupMember, last_id: int) -> bool:
    """Avança o ponteiro de leitura (e o de entrega) do membro; True se andou."""
    if (member.last_read_message_id or 0) < last_id:
        member.last_read_message_id = last_id
        if (member.last_delivered_message_id or 0) < last_id:
            member.last_delivered_message_id = last_id
        db.commit()
        return True
    return False


def senders_between(db: Session, group_id: int, after_id: int, up_to_id: int, exclude_user_id: int) -> set[int]:
    """Quem mandou mensagem no grupo no intervalo (after_id, up_to_id]."""
    rows = (
        db.query(GroupMessage.sender_id)
        .filter(
            GroupMessage.group_id == group_id,
            GroupMessage.id > after_id,
            GroupMessage.id <= up_to_id,
            GroupMessage.sender_id != exclude_user_id,
        )
        .distinct()
        .all()
    )
    return {r[0] for r in rows}


def mark_delivered(db: Session, user_id: int) -> set[int]:
    """Avança o ponteiro de entrega do usuário em todos os grupos dele até a
    última mensagem de cada um; devolve os remetentes cujas mensagens
    acabaram de chegar a ele (pra acordá-los com o novo status)."""
    latest = dict(
        db.query(GroupMessage.group_id, func.max(GroupMessage.id))
        .join(GroupMember, GroupMember.group_id == GroupMessage.group_id)
        .filter(GroupMember.user_id == user_id)
        .group_by(GroupMessage.group_id)
        .all()
    )
    senders: set[int] = set()
    for member in db.query(GroupMember).filter(GroupMember.user_id == user_id).all():
        top = latest.get(member.group_id)
        old = member.last_delivered_message_id or 0
        if top and top > old:
            senders |= senders_between(db, member.group_id, old, top, user_id)
            member.last_delivered_message_id = top
    db.commit()
    return senders


def count_unread_for_user(db: Session, user_id: int) -> int:
    """Soma das não lidas de todos os grupos do usuário numa query só (a
    mesma regra de `count_unread`, por grupo, com o ponteiro de cada membro)."""
    return (
        db.query(func.count(GroupMessage.id))
        .join(
            GroupMember,
            (GroupMember.group_id == GroupMessage.group_id) & (GroupMember.user_id == user_id),
        )
        .filter(
            GroupMessage.sender_id != user_id,
            GroupMessage.id > func.coalesce(GroupMember.last_read_message_id, 0),
        )
        .scalar()
        or 0
    )


def new_messages_since(
    db: Session, group_ids: list[int], exclude_user_id: int, since
) -> list[GroupMessage]:
    if not group_ids:
        return []
    return (
        db.query(GroupMessage)
        .filter(
            GroupMessage.group_id.in_(group_ids),
            GroupMessage.sender_id != exclude_user_id,
            GroupMessage.created_at > since,
        )
        .order_by(GroupMessage.id)
        .all()
    )
