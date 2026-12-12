import logging
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import TRASH_RETENTION_DAYS
from app.daos import comment as comment_dao
from app.daos import moderation as moderation_dao
from app.daos import post as post_dao
from app.daos import user as user_dao
from app.models.audit_log import AuditLogAction
from app.models.comment import Comment
from app.models.moderation import ModerationContentType
from app.models.notification import NotificationType
from app.models.post import Post
from app.models.user import User
from app.schemas.trash import TrashItemOut
from app.services import audit_log as audit_log_service
from app.services import moderation as moderation_service
from app.services import notification as notification_service

logger = logging.getLogger(__name__)


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _expires_at(value: datetime) -> datetime:
    return _aware(value) + timedelta(days=TRASH_RETENTION_DAYS)


def _expired(db: Session, content_type: ModerationContentType, content_id: int, deleted_at: datetime) -> bool:
    """Passou do prazo de restauração (conteúdo sob preservação legal nunca passa)."""
    if _expires_at(deleted_at) > datetime.now(timezone.utc):
        return False
    action = moderation_dao.current_action(db, content_type, content_id)
    return not (action and action.legal_hold)


def _recount_users(db: Session, user_ids: set[int]) -> None:
    for user_id in user_ids:
        user = user_dao.get_by_id(db, user_id)
        if user:
            user.posts_count = post_dao.count_by_author(db, user_id)
            user.comments_count = comment_dao.count_by_author(db, user_id)


def purge_expired(db: Session) -> None:
    """Elimina de vez o que passou do prazo da lixeira, salvo o que está sob
    preservação legal. Antes de apagar, desfaz as referências ao conteúdo
    (daos/post.py::clear_references): denúncias e o registro de moderação
    ficam, sem o conteúdo. Executada no acesso à lixeira e na inicialização;
    pode também ser chamada por um job externo sem efeitos colaterais."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=TRASH_RETENTION_DAYS)
    held_posts = moderation_dao.held_content_ids(db, ModerationContentType.POST)
    held_comments = moderation_dao.held_content_ids(db, ModerationContentType.COMMENT)
    posts = [
        p for p in db.query(Post).filter(Post.moderation_deleted_at <= cutoff).all()
        if p.id not in held_posts
    ]
    deleted_post_ids = {post.id for post in posts}
    comments = (
        db.query(Comment)
        .filter(
            Comment.moderation_deleted_at <= cutoff,
            Comment.moderation_deleted_root_id == Comment.id,
        )
        .all()
    )
    comments = [
        c for c in comments if c.post_id not in deleted_post_ids and c.id not in held_comments
    ]
    if not posts and not comments:
        return
    affected = {p.author_id for p in posts}
    affected.update(comment.author_id for post in posts for comment in post.comments)
    for root in comments:
        affected.update(
            row.author_id
            for row in db.query(Comment).filter(Comment.moderation_deleted_root_id == root.id).all()
        )

    actions = moderation_dao.mark_purged(db, ModerationContentType.POST, list(deleted_post_ids), now)
    actions += moderation_dao.mark_purged(db, ModerationContentType.COMMENT, [c.id for c in comments], now)
    # O aviso ao autor fica, mas sem a cópia do conteúdo removido.
    for action in actions:
        if action.notice is not None:
            action.notice.target_text = None
            action.notice.snapshot = None

    for post in posts:
        post_dao.clear_references(db, post)
        db.delete(post)
    for root in comments:
        comment_dao.clear_references(db, comment_dao.subtree_ids(root))
        # A relação cascade remove toda a subárvore deste item.
        db.delete(root)
    db.flush()
    _recount_users(db, affected)
    db.commit()


def purge_expired_safely(db: Session) -> None:
    """Para a inicialização: uma falha na eliminação nunca impede a API de subir."""
    try:
        purge_expired(db)
    except Exception:
        db.rollback()
        logger.exception("Falha ao eliminar itens vencidos da lixeira")


def list_items(db: Session) -> list[TrashItemOut]:
    purge_expired(db)
    posts = db.query(Post).filter(Post.moderation_deleted_at.is_not(None)).all()
    comments = (
        db.query(Comment)
        .filter(
            Comment.moderation_deleted_at.is_not(None),
            Comment.moderation_deleted_root_id == Comment.id,
        )
        .all()
    )
    actions = {
        "post": moderation_dao.current_actions(db, ModerationContentType.POST, [p.id for p in posts]),
        "comment": moderation_dao.current_actions(db, ModerationContentType.COMMENT, [c.id for c in comments]),
    }
    items: list[TrashItemOut] = []
    for item_type, rows in (("post", posts), ("comment", comments)):
        for row in rows:
            action = actions[item_type].get(row.id)
            deleted_at = _aware(row.moderation_deleted_at)
            deleted_by = user_dao.get_by_id(db, row.moderation_deleted_by_id)
            if deleted_by is None:
                continue
            items.append(
                TrashItemOut(
                    id=row.id,
                    type=item_type,
                    title=row.title if item_type == "post" else None,
                    content=row.content,
                    created_at=row.created_at,
                    deleted_at=deleted_at,
                    expires_at=_expires_at(deleted_at),
                    author=row.author,
                    deleted_by=deleted_by,
                    action_id=action.id if action else None,
                    reason=action.reason if action else None,
                    origin=action.origin if action else None,
                    legal_request_id=action.legal_request_id if action else None,
                    legal_hold=bool(action and action.legal_hold),
                )
            )
    return sorted(items, key=lambda item: item.deleted_at, reverse=True)


def restore(db: Session, item_type: str, item_id: int, moderator: User) -> None:
    if item_type == "post":
        post = post_dao.get_by_id_including_deleted(db, item_id)
        if not post or post.moderation_deleted_at is None:
            raise HTTPException(status_code=404, detail="Item não encontrado na lixeira")
        if _expired(db, ModerationContentType.POST, post.id, post.moderation_deleted_at):
            purge_expired(db)
            raise HTTPException(status_code=410, detail="O prazo de restauração expirou")
        post.moderation_deleted_at = None
        post.moderation_deleted_by_id = None
        affected_authors = {post.author_id} | {comment.author_id for comment in post.comments}
        author_id = post.author_id
        detail = post.content[:200]
        moderation_service.mark_restored(db, ModerationContentType.POST, post.id, moderator)
        log_detail = f"Post #{post.id}"
        action = AuditLogAction.POST_RESTORE
    elif item_type == "comment":
        root = comment_dao.get_by_id_including_deleted(db, item_id)
        if not root or root.moderation_deleted_root_id != item_id:
            raise HTTPException(status_code=404, detail="Item não encontrado na lixeira")
        if _expired(db, ModerationContentType.COMMENT, root.id, root.moderation_deleted_at):
            purge_expired(db)
            raise HTTPException(status_code=410, detail="O prazo de restauração expirou")
        rows = db.query(Comment).filter(Comment.moderation_deleted_root_id == item_id).all()
        affected_authors = {row.author_id for row in rows}
        for row in rows:
            row.moderation_deleted_at = None
            row.moderation_deleted_by_id = None
            row.moderation_deleted_root_id = None
        author_id = root.author_id
        detail = root.content[:200]
        moderation_service.mark_restored(db, ModerationContentType.COMMENT, root.id, moderator)
        log_detail = f"Comentário #{root.id}"
        action = AuditLogAction.COMMENT_RESTORE
    else:
        raise HTTPException(status_code=404, detail="Tipo de item inválido")
    db.flush()
    if item_type == "comment":
        post = post_dao.get_by_id(db, root.post_id)
        if post:
            post.comments_count = comment_dao.count_for_post(db, post.id)
    _recount_users(db, affected_authors)
    db.commit()
    if item_type == "post":
        notification_service.notify(
            db,
            user_id=author_id,
            type_=NotificationType.POST_RESTORED,
            content="Seu post foi restaurado pela moderação.",
            target_text=detail,
            post_id=post.id,
            push_title="Aviso da moderação",
            push_body="Seu post foi restaurado pela moderação.",
        )
    else:
        notification_service.notify(
            db,
            user_id=author_id,
            type_=NotificationType.COMMENT_RESTORED,
            content="Seu comentário foi restaurado pela moderação.",
            target_text=detail,
            post_id=root.post_id,
            push_title="Aviso da moderação",
            push_body="Seu comentário foi restaurado pela moderação.",
        )
    audit_log_service.log(db, moderator, action, author_id, log_detail)
