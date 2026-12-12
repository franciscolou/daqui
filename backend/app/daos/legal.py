from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.legal import LegalDocumentKind, LegalDocumentVersion


def get_current(db: Session, kind: LegalDocumentKind) -> LegalDocumentVersion | None:
    return db.scalar(
        select(LegalDocumentVersion)
        .where(LegalDocumentVersion.kind == kind)
        .order_by(LegalDocumentVersion.id.desc())
        .limit(1)
    )


def create(
    db: Session,
    kind: LegalDocumentKind,
    content_pt: str,
    content_en: str,
    created_by_id: int,
) -> LegalDocumentVersion:
    version = LegalDocumentVersion(
        kind=kind,
        content_pt=content_pt,
        content_en=content_en,
        created_by_id=created_by_id,
    )
    db.add(version)
    db.commit()
    db.refresh(version)
    return version
