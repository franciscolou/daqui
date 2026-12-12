from fastapi import Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_owner, get_db
from app.models.user import User
from app.schemas.legal import (
    LegalDocumentAdminOut,
    LegalDocumentOut,
    LegalDocumentUpdate,
)
from app.services import legal


def get_document(
    kind: str,
    lang: str = Query("pt"),
    db: Session = Depends(get_db),
) -> LegalDocumentOut:
    return legal.get_document(db, kind, lang)


def get_admin_document(
    kind: str,
    db: Session = Depends(get_db),
    _owner: User = Depends(get_current_owner),
) -> LegalDocumentAdminOut:
    return legal.get_admin_document(db, kind)


def update_document(
    kind: str,
    payload: LegalDocumentUpdate,
    db: Session = Depends(get_db),
    owner: User = Depends(get_current_owner),
) -> LegalDocumentAdminOut:
    return legal.update_document(db, kind, payload, owner)
