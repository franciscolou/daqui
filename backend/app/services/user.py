import secrets
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core import realtime_registry
from app.core.security import hash_password, verify_password
from app.core.uploads import save_data_url_image
from app.daos import comment as comment_dao
from app.daos import mention as mention_dao
from app.daos import post as post_dao
from app.daos import push_token as push_token_dao
from app.daos import session as session_dao
from app.daos import user as user_dao
from app.models.audit_log import AuditLogAction
from app.models.user import User
from app.schemas.user import (
    USERNAME_RE,
    AccountDeleteIn,
    CommunityStats,
    NeighborhoodStats,
    UserAdminOut,
    UserDeleteIn,
    UsernameAvailability,
    UserPublic,
    UserSuspendIn,
    UserUpdate,
)
from app.services import audit_log as audit_log_service
from app.services import block as block_service
from app.services import comment as comment_service
from app.services import group as group_service
from app.services import post as post_service


def public_view(viewer: User, target: User, *, is_blocked: bool = False) -> UserPublic:
    """Serializa um usuário. Qualquer usuário pode ver o perfil completo de
    qualquer bairro — o isolamento fica só no feed. A localização privada
    (coordenadas; bairro de quem o ocultou; tudo de conta empresarial) já sai
    filtrada do próprio UserPublic — só o dono do perfil a vê."""
    view = UserPublic.model_validate(target)
    if viewer.id == target.id:
        view.neighborhood = target.neighborhood
        view.city, view.state = target.city, target.state
        view.latitude, view.longitude = target.latitude, target.longitude
    view.is_blocked = is_blocked
    return view


def get_neighbors(db: Session, user: User) -> list[User]:
    # Sem bairro (conta nova, conta empresarial sem bairro de atuação): "" casaria
    # com todo mundo que também não tem bairro.
    if not user.neighborhood:
        return []
    hidden = block_service.hidden_ids(db, user)
    return [u for u in user_dao.get_neighbors(db, user.neighborhood, exclude_id=user.id) if u.id not in hidden]


def get_popular(db: Session, user: User) -> list[User]:
    # Restrito ao bairro do usuário (widget "Vizinhos em destaque").
    if not user.neighborhood:
        return []
    hidden = block_service.hidden_ids(db, user)
    return [u for u in user_dao.get_popular(db, neighborhood=user.neighborhood, exclude_id=user.id) if u.id not in hidden]


def get_by_id(db: Session, viewer: User, user_id: int) -> UserPublic:
    user = user_dao.get_by_id(db, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    return public_view(viewer, user, is_blocked=block_service.has_blocked(db, viewer, user.id))


def get_by_username(db: Session, viewer: User, username: str) -> UserPublic:
    """Resolve um @handle → perfil público (usado ao tocar numa menção)."""
    user = user_dao.get_by_username(db, (username or "").strip().lower())
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    return public_view(viewer, user, is_blocked=block_service.has_blocked(db, viewer, user.id))


def block_user(db: Session, viewer: User, user_id: int) -> None:
    block_service.block(db, viewer, user_id)


def unblock_user(db: Session, viewer: User, user_id: int) -> None:
    block_service.unblock(db, viewer, user_id)


def list_blocked(db: Session, viewer: User) -> list[UserPublic]:
    return [public_view(viewer, u, is_blocked=True) for u in block_service.list_blocked(db, viewer)]


def check_username(db: Session, user: User, username: str) -> UsernameAvailability:
    normalized = username.strip().lower()
    valid = bool(USERNAME_RE.match(normalized))
    available = False
    if valid:
        existing = user_dao.get_by_username(db, normalized)
        available = existing is None or existing.id == user.id
    return UsernameAvailability(username=normalized, valid=valid, available=available)


def get_neighborhood_stats(db: Session, user: User) -> NeighborhoodStats:
    return NeighborhoodStats(
        neighborhood=user.neighborhood,
        neighbors=user_dao.count_by_neighborhood(db, user.neighborhood),
        posts=post_dao.count_feed(db, [user.neighborhood], None),
    )


def community_stats(db: Session) -> CommunityStats:
    """Total de contas + fotos reais mais recentes — vitrine pública da tela de
    boas-vindas (sem login, ver `routers/auth.py::/auth/community-stats`)."""
    return CommunityStats(
        total_users=user_dao.count_all(db),
        avatar_urls=user_dao.get_avatar_samples(db),
    )


def update_me(db: Session, user: User, payload: UserUpdate) -> User:
    data = payload.model_dump(exclude_none=True)
    # Conta empresarial: "Morador" e localização no perfil não se aplicam.
    if user.is_business:
        data.pop("show_location", None)
        data.pop("hide_resident_badge", None)

    new_username = data.get("username")
    renamed_from = None
    if new_username and new_username != user.username:
        existing = user_dao.get_by_username(db, new_username)
        if existing and existing.id != user.id:
            raise HTTPException(status_code=409, detail="Este nome de usuário já está em uso")
        renamed_from = user.username

    updated = user_dao.update(db, user, data)
    if renamed_from:
        # Menção é texto literal no conteúdo: sem isso, todo `@antigo` já
        # publicado deixaria de resolver (mesmo caminho de services/staff.py).
        mention_dao.rewrite_handle(db, renamed_from, new_username)
    return updated


def update_avatar(db: Session, user: User, base_url: str, data_url: str) -> User:
    avatar_url = save_data_url_image(base_url, data_url, prefix=str(user.id))
    return user_dao.update(db, user, {"avatar_url": avatar_url})


def remove_avatar(db: Session, user: User) -> User:
    """Volta pro avatar padrão (inicial do nome). O arquivo antigo fica no
    disco de propósito: pode estar referenciado por conteúdo já publicado."""
    return user_dao.update(db, user, {"avatar_url": None})


def update_cover(db: Session, user: User, base_url: str, data_url: str) -> User:
    cover_url = save_data_url_image(base_url, data_url, prefix=f"{user.id}_cover")
    return user_dao.update(db, user, {"cover_url": cover_url})


# ── Moderação ─────────────────────────────────────────────────────────
def _admin_out(u: User) -> UserAdminOut:
    # Moderação vê a localização completa (UserPublic.model_validate a filtraria).
    base = UserAdminOut.model_validate(u)
    return UserAdminOut(
        **base.model_dump(exclude={"is_suspended", "suspended_until", "suspension_reason", "cnpj"}),
        is_suspended=u.is_currently_suspended,
        suspended_until=u.suspended_until,
        suspension_reason=u.suspension_reason or None,
        cnpj=u.cnpj,
    )


def admin_get(db: Session, user_id: int) -> UserAdminOut:
    target = user_dao.get_by_id(db, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    return _admin_out(target)


def admin_search(db: Session, query: str) -> list[UserAdminOut]:
    query = query.strip()
    if not query:
        return []
    # Busca irrestrita a bairro: o moderador precisa achar qualquer usuário.
    users = user_dao.search(db, query, limit=30)
    return [_admin_out(u) for u in users]


def admin_suspend(db: Session, user_id: int, payload: UserSuspendIn, moderator: User) -> UserAdminOut:
    target = user_dao.get_by_id(db, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    if target.is_moderator:
        raise HTTPException(status_code=400, detail="Não é possível suspender um moderador")

    until = payload.until
    if until is not None:
        if until.tzinfo is None:
            until = until.replace(tzinfo=timezone.utc)
        if until <= datetime.now(timezone.utc):
            raise HTTPException(status_code=400, detail="A data de suspensão deve estar no futuro")

    reason = (payload.reason or "").strip()
    user_dao.update(
        db,
        target,
        {"is_suspended": True, "suspended_until": until, "suspension_reason": reason},
    )

    period = "por tempo indeterminado" if until is None else f"até {until.strftime('%d/%m/%Y %H:%M')}"
    detail = f"Suspensão {period}" + (f" — {reason}" if reason else "")
    audit_log_service.log(db, moderator, AuditLogAction.USER_SUSPEND, target.id, detail)
    realtime_registry.wake(target.id)
    return _admin_out(target)


def admin_unsuspend(db: Session, user_id: int, moderator: User) -> UserAdminOut:
    target = user_dao.get_by_id(db, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")

    user_dao.update(
        db, target, {"is_suspended": False, "suspended_until": None, "suspension_reason": ""}
    )
    audit_log_service.log(db, moderator, AuditLogAction.USER_UNSUSPEND, target.id, "Suspensão revogada")
    return _admin_out(target)


def _anonymize(db: Session, target: User, reason: str) -> None:
    """Apaga credenciais e dados pessoais da conta, preservando a linha (pra não
    quebrar autoria de conteúdo, conversas, denúncias e auditoria). Comum à
    exclusão pela moderação e à exclusão pelo próprio usuário."""
    anonymized_username = f"conta_excluida_{target.id}"
    mention_dao.rewrite_handle(db, target.username, anonymized_username)
    user_dao.update(
        db,
        target,
        {
            "username": anonymized_username,
            "name": "Conta excluída",
            "email": f"deleted-{target.id}-{secrets.token_hex(8)}@deleted.invalid",
            "hashed_password": hash_password(secrets.token_urlsafe(32)),
            "google_id": None,
            "cnpj": None,
            "bio": "",
            "avatar_url": None,
            "cover_url": None,
            "neighborhood": "",
            "city": "",
            "state": "",
            "latitude": None,
            "longitude": None,
            "verified": False,
            "email_verified": False,
            "verification_code_hash": None,
            "verification_code_expires_at": None,
            "totp_secret": None,
            "totp_enabled": False,
            "show_location": False,
            "searchable": False,
            "is_suspended": True,
            "suspended_until": None,
            "suspension_reason": reason,
        },
    )


def delete_own_account(db: Session, user: User, payload: AccountDeleteIn) -> None:
    """Exclusão de conta pelo próprio usuário (Configurações → Conta).

    Diferente da exclusão pela moderação (que preserva o conteúdo pra fins de
    apuração), aqui o conteúdo público do usuário sai junto: posts e
    comentários são apagados, grupos dos quais ele é dono passam pro próximo
    administrador/membro mais antigo (ou são excluídos se ficarem vazios), e
    todas as sessões/dispositivos de push são desconectados. A linha do
    `User` é anonimizada (mesmo `_anonymize` da moderação), não apagada —
    mensagens diretas já trocadas continuam no histórico do outro lado,
    atribuídas a "Conta excluída".
    """
    if user.is_moderator:
        raise HTTPException(
            status_code=400,
            detail="Contas da equipe não podem ser excluídas por aqui; fale com o Owner.",
        )
    if payload.username.strip().lower().removeprefix("@") != user.username.lower():
        raise HTTPException(status_code=400, detail="O nome de usuário digitado não corresponde à sua conta")
    if user.has_password and not verify_password(payload.password or "", user.hashed_password):
        raise HTTPException(status_code=400, detail="Senha incorreta")

    for post in post_dao.list_by_author(db, user.id):
        post_service.delete_post(db, post.id, user)
    for comment in comment_dao.list_by_author(db, user.id):
        # Pode já ter saído junto com um post apagado acima (comentário no
        # próprio post) — o service levanta 404 nesse caso.
        try:
            comment_service.delete(db, comment.id, user)
        except HTTPException:
            db.rollback()
    group_service.release_memberships(db, user)
    push_token_dao.remove_all_for_user(db, user.id)
    session_dao.revoke_all_for_user(db, user.id)
    _anonymize(db, user, "Conta excluída pelo usuário")
    # Derruba na hora o websocket de todos os dispositivos (forced_logout).
    realtime_registry.wake(user.id)


def admin_delete(db: Session, user_id: int, payload: UserDeleteIn, moderator: User) -> None:
    """Exclui o acesso e anonimiza irreversivelmente os dados da conta.

    A linha é preservada para não quebrar autoria de conteúdo, conversas,
    denúncias e auditoria; nenhuma credencial ou dado pessoal permanece nela.
    """
    target = user_dao.get_by_id(db, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    if target.is_moderator:
        raise HTTPException(status_code=400, detail="Contas da equipe devem ser gerenciadas na seção Equipe")
    if target.suspension_reason == "Conta excluída pela moderação":
        raise HTTPException(status_code=410, detail="Esta conta já foi excluída")
    if payload.username.strip().lower().removeprefix("@") != target.username.lower():
        raise HTTPException(status_code=400, detail="O nome de usuário digitado não corresponde à conta")

    old_username = target.username
    old_name = target.name
    _anonymize(db, target, "Conta excluída pela moderação")
    audit_log_service.log(
        db,
        moderator,
        AuditLogAction.USER_DELETE,
        target.id,
        f"Conta excluída permanentemente: {old_name} (@{old_username})",
    )
    realtime_registry.wake(target.id)
