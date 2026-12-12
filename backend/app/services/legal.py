from datetime import datetime, timezone
from functools import cache
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.daos import legal as legal_dao
from app.models.audit_log import AuditLogAction
from app.models.legal import LegalDocumentKind
from app.models.user import User
from app.schemas.legal import (
    LegalDocumentAdminOut,
    LegalDocumentOut,
    LegalDocumentUpdate,
)
from app.schemas.user import UserPublic
from app.services import audit_log as audit_log_service

# Texto que vale enquanto o Owner nunca salvou o documento pelo painel.
DEFAULTS_DIR = Path(__file__).resolve().parent.parent / "legal_defaults"
# Data mostrada no app para o texto padrão ("Atualizado em ...").
DEFAULTS_UPDATED_AT = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)

LANGS = ("pt", "en")
TITLES = {LegalDocumentKind.TERMS: "Termos de uso", LegalDocumentKind.PRIVACY: "Política de privacidade"}


@cache
def _default(kind: LegalDocumentKind, lang: str) -> str:
    return (DEFAULTS_DIR / f"{kind.value}.{lang}.md").read_text(encoding="utf-8")


def _kind(value: str) -> LegalDocumentKind:
    try:
        return LegalDocumentKind(value)
    except ValueError:
        raise HTTPException(status_code=404, detail="Documento não encontrado") from None


def get_document(db: Session, kind: str, lang: str) -> LegalDocumentOut:
    doc = _kind(kind)
    if lang not in LANGS:
        lang = "pt"
    current = legal_dao.get_current(db, doc)
    if current is None:
        content, updated_at = _default(doc, lang), DEFAULTS_UPDATED_AT
    else:
        content = current.content_en if lang == "en" else current.content_pt
        updated_at = current.created_at
    return LegalDocumentOut(kind=doc.value, lang=lang, content=content, updated_at=updated_at)


def get_admin_document(db: Session, kind: str) -> LegalDocumentAdminOut:
    doc = _kind(kind)
    current = legal_dao.get_current(db, doc)
    if current is None:
        return LegalDocumentAdminOut(
            kind=doc.value,
            content_pt=_default(doc, "pt"),
            content_en=_default(doc, "en"),
            updated_at=DEFAULTS_UPDATED_AT,
        )
    return LegalDocumentAdminOut(
        kind=doc.value,
        content_pt=current.content_pt,
        content_en=current.content_en,
        updated_at=current.created_at,
        updated_by=UserPublic.model_validate(current.created_by) if current.created_by else None,
    )


def update_document(
    db: Session, kind: str, payload: LegalDocumentUpdate, owner: User
) -> LegalDocumentAdminOut:
    doc = _kind(kind)
    before = get_admin_document(db, kind)
    if before.content_pt == payload.content_pt and before.content_en == payload.content_en:
        raise HTTPException(status_code=400, detail="Nenhuma alteração para salvar")
    legal_dao.create(db, doc, payload.content_pt, payload.content_en, owner.id)
    audit_log_service.log(db, owner, AuditLogAction.LEGAL_UPDATE, None, TITLES[doc])
    return get_admin_document(db, kind)
