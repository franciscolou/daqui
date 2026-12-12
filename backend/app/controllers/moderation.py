from datetime import date

from fastapi import Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import (
    get_current_admin,
    get_current_moderator,
    get_current_owner,
    get_db,
)
from app.models.moderation import LegalRequestKind, LegalRequestStatus
from app.models.user import User
from app.schemas.moderation import (
    LegalHoldUpdate,
    LegalRequestCreate,
    LegalRequestOut,
    LegalRequestUpdate,
    ModerationActionOut,
)
from app.schemas.transparency import TransparencyReport
from app.services import moderation, transparency


def list_legal_requests(
    kind: LegalRequestKind | None = None,
    status: LegalRequestStatus | None = None,
    db: Session = Depends(get_db),
    _admin: User = Depends(get_current_moderator),
) -> list[LegalRequestOut]:
    return moderation.list_legal_requests(db, kind, status)


def create_legal_request(
    payload: LegalRequestCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
) -> LegalRequestOut:
    return moderation.create_legal_request(db, payload, admin)


def update_legal_request(
    request_id: int,
    payload: LegalRequestUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
) -> LegalRequestOut:
    return moderation.update_legal_request(db, request_id, payload, admin)


def set_legal_hold(
    action_id: int,
    payload: LegalHoldUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
) -> ModerationActionOut:
    return moderation.set_legal_hold(db, action_id, payload.legal_hold, admin)


def author_history(
    user_id: int,
    db: Session = Depends(get_db),
    _mod: User = Depends(get_current_moderator),
) -> list[ModerationActionOut]:
    return moderation.history_for_author(db, user_id)


def transparency_report(
    start: date = Query(...),
    end: date = Query(...),
    db: Session = Depends(get_db),
    _owner: User = Depends(get_current_owner),
) -> TransparencyReport:
    return transparency.build_report(db, start, end)
