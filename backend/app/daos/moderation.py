from datetime import datetime

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.moderation import (
    LegalRequest,
    LegalRequestKind,
    LegalRequestStatus,
    ModerationAction,
    ModerationContentType,
)
from app.models.report import Report, ReportStatus


def create_action(db: Session, **fields) -> ModerationAction:
    action = ModerationAction(**fields)
    db.add(action)
    db.flush()
    return action


def get_action(db: Session, action_id: int) -> ModerationAction | None:
    return db.get(ModerationAction, action_id)


def current_action(
    db: Session, content_type: ModerationContentType, content_id: int
) -> ModerationAction | None:
    """A remoção em vigor de um conteúdo (a mais recente ainda não desfeita)."""
    return (
        db.query(ModerationAction)
        .filter(
            ModerationAction.content_type == content_type,
            ModerationAction.content_id == content_id,
            ModerationAction.restored_at.is_(None),
            ModerationAction.purged_at.is_(None),
        )
        .order_by(ModerationAction.id.desc())
        .first()
    )


def current_actions(
    db: Session, content_type: ModerationContentType, content_ids: list[int]
) -> dict[int, ModerationAction]:
    if not content_ids:
        return {}
    rows = (
        db.query(ModerationAction)
        .filter(
            ModerationAction.content_type == content_type,
            ModerationAction.content_id.in_(content_ids),
            ModerationAction.restored_at.is_(None),
            ModerationAction.purged_at.is_(None),
        )
        .order_by(ModerationAction.id)
        .all()
    )
    return {row.content_id: row for row in rows}


def held_content_ids(db: Session, content_type: ModerationContentType) -> set[int]:
    """Conteúdos removidos sob preservação legal (não podem ser eliminados)."""
    return {
        cid
        for (cid,) in db.query(ModerationAction.content_id).filter(
            ModerationAction.content_type == content_type,
            ModerationAction.legal_hold.is_(True),
            ModerationAction.restored_at.is_(None),
            ModerationAction.purged_at.is_(None),
        )
    }


def mark_purged(
    db: Session, content_type: ModerationContentType, content_ids: list[int], when: datetime
) -> list[ModerationAction]:
    if not content_ids:
        return []
    actions = (
        db.query(ModerationAction)
        .filter(
            ModerationAction.content_type == content_type,
            ModerationAction.content_id.in_(content_ids),
            ModerationAction.restored_at.is_(None),
            ModerationAction.purged_at.is_(None),
        )
        .all()
    )
    for action in actions:
        action.purged_at = when
    return actions


def resolve_pending_reports(db: Session, content_type: ModerationContentType, content_id: int) -> int:
    """Denúncias pendentes do conteúdo removido viram revisadas."""
    column = Report.post_id if content_type == ModerationContentType.POST else Report.comment_id
    return (
        db.query(Report)
        .filter(column == content_id, Report.status == ReportStatus.PENDING)
        .update({Report.status: ReportStatus.REVIEWED}, synchronize_session=False)
    )


def actions_by_author(db: Session, author_id: int) -> list[ModerationAction]:
    return (
        db.query(ModerationAction)
        .filter(ModerationAction.author_id == author_id)
        .order_by(ModerationAction.removed_at.desc())
        .all()
    )


# ── Solicitações legais ──────────────────────────────────────────────
def list_legal_requests(
    db: Session, kind: LegalRequestKind | None, status: LegalRequestStatus | None
) -> list[LegalRequest]:
    q = db.query(LegalRequest)
    if kind:
        q = q.filter(LegalRequest.kind == kind)
    if status:
        q = q.filter(LegalRequest.status == status)
    return q.order_by(LegalRequest.received_on.desc(), LegalRequest.id.desc()).all()


def get_legal_request(db: Session, request_id: int) -> LegalRequest | None:
    return db.get(LegalRequest, request_id)


def create_legal_request(db: Session, created_by_id: int, **fields) -> LegalRequest:
    request = LegalRequest(created_by_id=created_by_id, **fields)
    db.add(request)
    db.commit()
    db.refresh(request)
    return request


def removals_by_request(db: Session, request_ids: list[int]) -> dict[int, int]:
    if not request_ids:
        return {}
    rows = (
        db.query(ModerationAction.legal_request_id, func.count(ModerationAction.id))
        .filter(ModerationAction.legal_request_id.in_(request_ids))
        .group_by(ModerationAction.legal_request_id)
        .all()
    )
    return dict(rows)
