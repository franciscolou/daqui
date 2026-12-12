from datetime import datetime

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core import realtime_registry, typing_registry
from app.core.realtime_registry import WakeReason
from app.core.uploads import save_data_url_image, save_upload_media
from app.daos import group as group_dao
from app.daos import user as user_dao
from app.models.group import (
    Group,
    GroupMember,
    GroupMessage,
    GroupPrivacy,
    GroupRole,
)
from app.models.user import User
from app.schemas.attachment import AttachmentItem, AttachmentOut, MediaGalleryItem
from app.schemas.group import (
    GroupConversationOut,
    GroupCreate,
    GroupDetailOut,
    GroupJoinRequestOut,
    GroupMemberOut,
    GroupMessageOut,
    GroupOut,
    GroupUpdate,
)
from app.services import mutes as mute_service
from app.services import push as push_service


# ── Helpers de autorização ────────────────────────────────────────────
def _require_group(db: Session, group_id: int) -> Group:
    group = group_dao.get_by_id(db, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Grupo não encontrado")
    return group


def _require_membership(db: Session, group: Group, user: User) -> GroupMember:
    member = group_dao.get_membership(db, group.id, user.id)
    if not member:
        raise HTTPException(status_code=403, detail="Você não participa deste grupo")
    return member


def _require_manager(db: Session, group: Group, user: User) -> GroupMember:
    member = _require_membership(db, group, user)
    if member.role not in (GroupRole.OWNER, GroupRole.ADMIN):
        raise HTTPException(status_code=403, detail="Ação restrita a administradores")
    return member


# ── Serialização ──────────────────────────────────────────────────────
def _to_out(
    group: Group,
    my_role: GroupRole | None,
    my_request_pending: bool = False,
    is_muted: bool = False,
    muted_until: datetime | None = None,
) -> GroupOut:
    out = GroupOut.model_validate(group)
    out.my_role = GroupRole(my_role) if my_role is not None else None
    out.my_request_pending = my_request_pending
    out.is_muted = is_muted
    out.muted_until = muted_until
    return out


def _detail_out(
    db: Session,
    group: Group,
    user: User,
    my_role: GroupRole | None,
) -> GroupDetailOut:
    members = group_dao.list_members(db, group.id)
    out = GroupDetailOut.model_validate(group)
    out.my_role = GroupRole(my_role) if my_role is not None else None
    out.members = [GroupMemberOut.model_validate(m) for m in members]
    mute_status = mute_service.get_group_status(db, user.id, group.id)
    out.is_muted = mute_status.is_muted
    out.muted_until = mute_status.muted_until
    if my_role in (GroupRole.OWNER, GroupRole.ADMIN):
        requests = group_dao.list_join_requests(db, group.id)
        out.join_requests = [GroupJoinRequestOut.model_validate(r) for r in requests]
    elif my_role is None:
        pending = group_dao.get_join_request(db, group.id, user.id)
        out.my_request_pending = pending is not None
    return out


def _preview_text(msg: GroupMessage | None) -> str:
    if msg is None:
        return "Grupo criado"
    name = getattr(msg.sender, "name", "") or ""
    first = name.split(" ")[0] if name else ""
    content = msg.content or (
        ("🎥 Vídeo" if msg.media_type == "video" else "📷 Foto") if msg.media_url else ""
    )
    return f"{first}: {content}" if first else content


# ── CRUD ──────────────────────────────────────────────────────────────
def create_group(db: Session, user: User, payload: GroupCreate) -> GroupDetailOut:
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Dê um nome ao grupo")

    group = group_dao.create_group(
        db,
        name=name,
        description=payload.description.strip(),
        privacy=payload.privacy,
        avatar_url=payload.avatar_url,
        owner_id=user.id,
        neighborhood=user.neighborhood,
    )

    # Adiciona membros iniciais (ignora o próprio dono, ids inexistentes/repetidos
    # e vizinhos de outro bairro — o grupo é do bairro do dono).
    for uid in dict.fromkeys(payload.member_ids):
        if uid == user.id:
            continue
        target = user_dao.get_by_id(db, uid)
        if not target or target.neighborhood != group.neighborhood:
            continue
        if group_dao.get_membership(db, group.id, uid):
            continue
        group_dao.add_member(db, group.id, uid, GroupRole.MEMBER)

    db.refresh(group)
    return _detail_out(db, group, user, GroupRole.OWNER)


def get_group(db: Session, user: User, group_id: int) -> GroupDetailOut:
    group = _require_group(db, group_id)
    member = group_dao.get_membership(db, group.id, user.id)
    # Grupo fechado só é visível para membros.
    if member is None and group.privacy == GroupPrivacy.CLOSED:
        raise HTTPException(status_code=403, detail="Grupo fechado")
    return _detail_out(db, group, user, member.role if member else None)


def get_group_by_public_id(db: Session, user: User, public_id: str) -> GroupDetailOut:
    """Resolve a URL pública `/groups/{public_id}` pelo identificador opaco
    (ver models/group.py::public_id), sem expor o id sequencial."""
    group = group_dao.get_by_public_id(db, public_id)
    if not group:
        raise HTTPException(status_code=404, detail="Grupo não encontrado")
    member = group_dao.get_membership(db, group.id, user.id)
    if member is None and group.privacy == GroupPrivacy.CLOSED:
        raise HTTPException(status_code=403, detail="Grupo fechado")
    return _detail_out(db, group, user, member.role if member else None)


def update_group(
    db: Session, user: User, group_id: int, payload: GroupUpdate
) -> GroupDetailOut:
    group = _require_group(db, group_id)
    member = _require_manager(db, group, user)

    data: dict = {}
    if payload.name is not None:
        name = payload.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="Nome inválido")
        data["name"] = name
    if payload.description is not None:
        data["description"] = payload.description.strip()
    if payload.privacy is not None:
        data["privacy"] = payload.privacy
    if payload.avatar_url is not None:
        data["avatar_url"] = payload.avatar_url or None

    if data:
        group = group_dao.update_group(db, group, data)
    return _detail_out(db, group, user, member.role)


def set_avatar(
    db: Session, user: User, group_id: int, base_url: str, image: str
) -> GroupDetailOut:
    group = _require_group(db, group_id)
    member = _require_manager(db, group, user)  # dono ou admin
    avatar_url = save_data_url_image(base_url, image, prefix=f"group{group.id}")
    group = group_dao.update_group(db, group, {"avatar_url": avatar_url})
    return _detail_out(db, group, user, member.role)


def delete_group(db: Session, user: User, group_id: int) -> None:
    group = _require_group(db, group_id)
    if group.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Apenas o dono pode excluir o grupo")
    group_dao.delete_group(db, group)


# ── Descoberta / conversas ────────────────────────────────────────────
def list_conversations(db: Session, user: User) -> list[GroupConversationOut]:
    mark_delivered(db, user.id)
    muted = mute_service.group_mute_map(db, user.id)
    result: list[GroupConversationOut] = []
    for group in group_dao.list_user_groups(db, user.id):
        member = group_dao.get_membership(db, group.id, user.id)
        last = group_dao.last_message(db, group.id)
        unread = group_dao.count_unread(
            db, group.id, user.id, member.last_read_message_id if member else None
        )
        result.append(
            GroupConversationOut(
                group=_to_out(
                    group,
                    member.role if member else None,
                    is_muted=group.id in muted,
                    muted_until=muted.get(group.id),
                ),
                last_message=_preview_text(last),
                last_message_at=last.created_at if last else group.created_at,
                unread_count=unread,
            )
        )
    result.sort(key=lambda c: c.last_message_at, reverse=True)
    return result


def discover(db: Session, user: User, query: str) -> list[GroupOut]:
    groups = group_dao.discover_open(db, query, user.id, user.neighborhood)
    return [
        _to_out(g, None, my_request_pending=group_dao.get_join_request(db, g.id, user.id) is not None)
        for g in groups
    ]


# ── Membros ───────────────────────────────────────────────────────────
def join(db: Session, user: User, group_id: int) -> GroupDetailOut:
    group = _require_group(db, group_id)
    if group.privacy == GroupPrivacy.CLOSED:
        raise HTTPException(status_code=403, detail="Grupo fechado: entrada só por convite")
    if user.neighborhood != group.neighborhood:
        raise HTTPException(
            status_code=403, detail="Este grupo é de outro bairro"
        )
    existing = group_dao.get_membership(db, group.id, user.id)
    if existing:
        return _detail_out(db, group, user, existing.role)

    if group.privacy == GroupPrivacy.REQUEST:
        if not group_dao.get_join_request(db, group.id, user.id):
            group_dao.create_join_request(db, group.id, user.id)
        return _detail_out(db, group, user, None)

    group_dao.add_member(db, group.id, user.id, GroupRole.MEMBER)
    return _detail_out(db, group, user, GroupRole.MEMBER)


def cancel_join_request(db: Session, user: User, group_id: int) -> None:
    group = _require_group(db, group_id)
    request = group_dao.get_join_request(db, group.id, user.id)
    if request:
        group_dao.delete_join_request(db, request)


def list_join_requests(db: Session, user: User, group_id: int) -> list[GroupJoinRequestOut]:
    group = _require_group(db, group_id)
    _require_manager(db, group, user)
    requests = group_dao.list_join_requests(db, group.id)
    return [GroupJoinRequestOut.model_validate(r) for r in requests]


def approve_join_request(db: Session, user: User, group_id: int, target_id: int) -> GroupDetailOut:
    group = _require_group(db, group_id)
    manager = _require_manager(db, group, user)
    request = group_dao.get_join_request(db, group.id, target_id)
    if not request:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada")
    group_dao.delete_join_request(db, request)
    if not group_dao.get_membership(db, group.id, target_id):
        group_dao.add_member(db, group.id, target_id, GroupRole.MEMBER)
    return _detail_out(db, group, user, manager.role)


def reject_join_request(db: Session, user: User, group_id: int, target_id: int) -> GroupDetailOut:
    group = _require_group(db, group_id)
    manager = _require_manager(db, group, user)
    request = group_dao.get_join_request(db, group.id, target_id)
    if not request:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada")
    group_dao.delete_join_request(db, request)
    return _detail_out(db, group, user, manager.role)


def release_memberships(db: Session, user: User) -> None:
    """Exclusão de conta: tira o usuário de todos os grupos. Grupo do qual ele
    é dono passa pro próximo da fila (admin mais antigo, senão membro mais
    antigo — mesma ordem de `list_members`); sem mais ninguém, é excluído."""
    for group in group_dao.list_user_groups(db, user.id):
        member = group_dao.get_membership(db, group.id, user.id)
        if not member:
            continue
        if member.role == GroupRole.OWNER:
            heir = next((m for m in group_dao.list_members(db, group.id) if m.user_id != user.id), None)
            if heir is None:
                group_dao.delete_group(db, group)
                continue
            group_dao.set_role(db, heir, GroupRole.OWNER)
            group_dao.update_group(db, group, {"owner_id": heir.user_id})
        group_dao.remove_member(db, member)


def leave(db: Session, user: User, group_id: int) -> None:
    group = _require_group(db, group_id)
    member = _require_membership(db, group, user)
    if member.role == GroupRole.OWNER:
        raise HTTPException(
            status_code=400,
            detail="O dono não pode sair; transfira ou exclua o grupo",
        )
    group_dao.remove_member(db, member)


def add_member(db: Session, user: User, group_id: int, target_id: int) -> GroupDetailOut:
    group = _require_group(db, group_id)
    manager = _require_manager(db, group, user)
    target = user_dao.get_by_id(db, target_id)
    if not target:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    if target.neighborhood != group.neighborhood:
        raise HTTPException(
            status_code=400, detail="Só vizinhos do bairro do grupo podem entrar"
        )
    if group_dao.get_membership(db, group.id, target_id):
        raise HTTPException(status_code=400, detail="Usuário já é membro")
    group_dao.add_member(db, group.id, target_id, GroupRole.MEMBER)
    return _detail_out(db, group, user, manager.role)


def remove_member(db: Session, user: User, group_id: int, target_id: int) -> GroupDetailOut:
    group = _require_group(db, group_id)
    manager = _require_manager(db, group, user)
    target = group_dao.get_membership(db, group.id, target_id)
    if not target:
        raise HTTPException(status_code=404, detail="Membro não encontrado")
    if target.role == GroupRole.OWNER:
        raise HTTPException(status_code=400, detail="Não é possível remover o dono")
    # Admin não pode remover outro admin; só o dono pode.
    if target.role == GroupRole.ADMIN and manager.role != GroupRole.OWNER:
        raise HTTPException(status_code=403, detail="Só o dono pode remover um administrador")
    group_dao.remove_member(db, target)
    return _detail_out(db, group, user, manager.role)


def set_admin(
    db: Session, user: User, group_id: int, target_id: int, make_admin: bool
) -> GroupDetailOut:
    group = _require_group(db, group_id)
    if group.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Apenas o dono nomeia administradores")
    target = group_dao.get_membership(db, group.id, target_id)
    if not target:
        raise HTTPException(status_code=404, detail="Membro não encontrado")
    if target.role == GroupRole.OWNER:
        raise HTTPException(status_code=400, detail="O dono já administra o grupo")
    group_dao.set_role(db, target, GroupRole.ADMIN if make_admin else GroupRole.MEMBER)
    return _detail_out(db, group, user, GroupRole.OWNER)


# ── Mensagens ─────────────────────────────────────────────────────────
def get_thread(db: Session, user: User, group_id: int) -> list[GroupMessageOut]:
    group = _require_group(db, group_id)
    member = _require_membership(db, group, user)
    messages = group_dao.get_messages(db, group.id)
    if messages:
        before = member.last_read_message_id or 0
        mark_delivered(db, user.id)
        if group_dao.mark_read(db, member, messages[-1].id):
            # Sincroniza o contador de não-lidas nos outros dispositivos...
            realtime_registry.wake(user.id, WakeReason.MESSAGES_READ, getattr(user, "current_session_id", None))
            # ...e quem mandou o que acabei de ler pode virar "lida por todos".
            for sender_id in group_dao.senders_between(db, group.id, before, messages[-1].id, user.id):
                realtime_registry.wake(sender_id, WakeReason.MESSAGES_STATUS)
    return _with_status(db, group.id, user.id, messages)


def mark_delivered(db: Session, user_id: int) -> None:
    """Mesmo papel de services/message.py::mark_delivered, pros grupos."""
    for sender_id in group_dao.mark_delivered(db, user_id):
        realtime_registry.wake(sender_id, WakeReason.MESSAGES_STATUS)


def _with_status(db: Session, group_id: int, user_id: int, messages: list) -> list[GroupMessageOut]:
    """Status das MINHAS mensagens: entregue/lida quando todo membro que já
    estava no grupo quando ela foi enviada (quem entrou depois não conta)
    passou dela no ponteiro de entrega/leitura."""
    others = [m for m in group_dao.list_members(db, group_id) if m.user_id != user_id]
    out = []
    for msg in messages:
        item = GroupMessageOut.model_validate(msg)
        if msg.sender_id == user_id:
            audience = [m for m in others if _joined_before(m, msg)]
            if audience and all((m.last_read_message_id or 0) >= msg.id for m in audience):
                item.status = "read"
            elif audience and all((m.last_delivered_message_id or 0) >= msg.id for m in audience):
                item.status = "delivered"
            else:
                item.status = "sent"
        out.append(item)
    return out


def _joined_before(member, msg) -> bool:
    joined, sent = member.joined_at, msg.created_at
    if joined is None or sent is None:
        return True
    if joined.tzinfo is None:
        joined = joined.replace(tzinfo=sent.tzinfo)
    if sent.tzinfo is None:
        sent = sent.replace(tzinfo=joined.tzinfo)
    return joined <= sent


def send_message(
    db: Session,
    user: User,
    group_id: int,
    content: str,
    reply_to_id: int | None = None,
    media_url: str | None = None,
    media_type: str | None = None,
    media: list[AttachmentItem] | None = None,
) -> GroupMessageOut:
    group = _require_group(db, group_id)
    member = _require_membership(db, group, user)
    content = content.strip()
    if not content and media_url is None and not media:
        raise HTTPException(status_code=400, detail="Mensagem vazia")
    if reply_to_id is not None:
        replied = group_dao.get_message_by_id(db, reply_to_id)
        if not replied or replied.group_id != group.id:
            raise HTTPException(status_code=404, detail="Mensagem respondida não encontrada")
    serialized_media = [item.model_dump(mode="json") for item in (media or [])]
    first_media = serialized_media[0] if serialized_media else None
    media_url = first_media["url"] if first_media else media_url
    media_type = first_media["type"] if first_media else media_type
    msg = group_dao.create_message(
        db, group.id, user.id, content, reply_to_id, media_url=media_url,
        media_type=media_type, media=serialized_media or None
    )
    group_dao.mark_read(db, member, msg.id)
    typing_registry.clear_group_typing(group.id, user.id)

    # Sem texto (mensagem só com foto/vídeo): prévia própria pro push.
    notify_text = content or (("🎥 Vídeo" if media_type == "video" else "📷 Foto") if media_url else "")
    for other_member in group_dao.list_members(db, group.id):
        if other_member.user_id == user.id:
            continue
        # Acorda o polling do /ws na hora, independente de mute/notify_messages
        # (isso só afeta push — mesmo espírito do contador de não-lidas).
        realtime_registry.wake(other_member.user_id)
        if not other_member.user.notify_messages:
            continue
        if mute_service.get_group_status(db, other_member.user_id, group.id).is_muted:
            continue
        push_service.notify_user(
            db,
            other_member.user_id,
            group.name,
            f"{user.name}: {notify_text}",
            # `publicId` é o que o app usa pra montar o deep link
            # `/groups/{publicId}` sem expor o id sequencial (ver lib/push.ts).
            data={"type": "group", "groupId": group.id, "publicId": group.public_id},
        )

    out = GroupMessageOut.model_validate(msg)
    out.status = "sent"
    return out


def upload_media(db: Session, user: User, group_id: int, base_url: str, file: UploadFile) -> AttachmentOut:
    group = _require_group(db, group_id)
    _require_membership(db, group, user)
    url, media_type = save_upload_media(base_url, file, prefix=f"group_{group.id}_{user.id}", private=True)
    return AttachmentOut(url=url, type=media_type)


def list_media(db: Session, user: User, group_id: int) -> list[MediaGalleryItem]:
    """Galeria de fotos/vídeos já compartilhados no grupo — usada pela tela de
    info (ver components/MediaGalleryView.tsx no frontend)."""
    group = _require_group(db, group_id)
    _require_membership(db, group, user)
    messages = group_dao.get_media_messages(db, group.id)
    return [
        MediaGalleryItem(id=m.id, url=m.media_url, type=m.media_type, created_at=m.created_at)
        for m in messages
    ]
