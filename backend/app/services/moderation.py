from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.daos import moderation as moderation_dao
from app.models.audit_log import AuditLogAction
from app.models.moderation import (
    LegalRequestKind,
    LegalRequestStatus,
    ModerationAction,
    ModerationContentType,
    ModerationOrigin,
    ModerationReason,
)
from app.models.user import User
from app.schemas.moderation import (
    LEGAL_ORIGINS,
    LegalRequestCreate,
    LegalRequestOut,
    LegalRequestUpdate,
    ModerationActionOut,
    ModerationRemoval,
)
from app.services import audit_log as audit_log_service

# Rótulos em português, para o log de auditoria (o painel tem os seus).
REASON_LABELS = {
    ModerationReason.ILLEGAL: "Conteúdo ilegal",
    ModerationReason.HATE: "Discriminação, ódio ou incitação à violência",
    ModerationReason.HARASSMENT: "Ofensa, difamação ou assédio",
    ModerationReason.SCAM: "Golpe ou fraude",
    ModerationReason.SPAM: "Spam",
    ModerationReason.PRIVACY: "Privacidade ou imagem de terceiros",
    ModerationReason.IMPERSONATION: "Falsa identidade",
    ModerationReason.MALWARE: "Vírus ou programa malicioso",
    ModerationReason.WRONG_CATEGORY: "Categoria errada",
    ModerationReason.OTHER: "Outro motivo",
}
ORIGIN_LABELS = {
    ModerationOrigin.REPORT: "denúncia",
    ModerationOrigin.PROACTIVE: "iniciativa da moderação",
    ModerationOrigin.COURT_ORDER: "ordem judicial",
    ModerationOrigin.EXTRAJUDICIAL_NOTICE: "notificação extrajudicial",
}
_CONTENT_LABELS = {ModerationContentType.POST: "Post", ModerationContentType.COMMENT: "Comentário"}


def describe(action: ModerationAction) -> str:
    """Detalhe do log de auditoria, sem nenhum trecho do conteúdo."""
    return (
        f"{_CONTENT_LABELS[action.content_type]} #{action.content_id} · "
        f"{REASON_LABELS[action.reason]} · {ORIGIN_LABELS[action.origin]}"
    )


def record_removal(
    db: Session,
    content_type: ModerationContentType,
    content_id: int,
    author_id: int,
    moderator: User,
    payload: ModerationRemoval,
) -> ModerationAction:
    """Grava a remoção (sem commit; quem chama já está numa transação)."""
    if payload.legal_request_id is not None:
        request = moderation_dao.get_legal_request(db, payload.legal_request_id)
        if not request or request.kind != LEGAL_ORIGINS[payload.origin]:
            raise HTTPException(status_code=400, detail="Solicitação legal inválida para esta origem")
    action = moderation_dao.create_action(
        db,
        content_type=content_type,
        content_id=content_id,
        author_id=author_id,
        moderator_id=moderator.id,
        reason=payload.reason,
        origin=payload.origin,
        legal_request_id=payload.legal_request_id,
        legal_hold=payload.legal_hold,
    )
    moderation_dao.resolve_pending_reports(db, content_type, content_id)
    return action


def mark_restored(
    db: Session, content_type: ModerationContentType, content_id: int, moderator: User
) -> ModerationAction | None:
    action = moderation_dao.current_action(db, content_type, content_id)
    if action:
        action.restored_at = datetime.now(timezone.utc)
        action.restored_by_id = moderator.id
        # Restaurado volta a ser conteúdo comum; a preservação não se aplica mais.
        action.legal_hold = False
    return action


def set_legal_hold(db: Session, action_id: int, hold: bool, actor: User) -> ModerationActionOut:
    action = moderation_dao.get_action(db, action_id)
    if not action:
        raise HTTPException(status_code=404, detail="Remoção não encontrada")
    if action.purged_at is not None:
        raise HTTPException(status_code=410, detail="O conteúdo já foi eliminado")
    if action.restored_at is not None:
        raise HTTPException(status_code=400, detail="O conteúdo já foi restaurado")
    action.legal_hold = hold
    db.commit()
    audit_log_service.log(
        db,
        actor,
        AuditLogAction.LEGAL_HOLD_SET if hold else AuditLogAction.LEGAL_HOLD_RELEASE,
        action.author_id,
        describe(action),
    )
    return ModerationActionOut.model_validate(action)


def history_for_author(db: Session, author_id: int) -> list[ModerationActionOut]:
    return [ModerationActionOut.model_validate(a) for a in moderation_dao.actions_by_author(db, author_id)]


# ── Solicitações legais ──────────────────────────────────────────────
_KIND_LABELS = {
    LegalRequestKind.COURT_ORDER: "Ordem judicial",
    LegalRequestKind.EXTRAJUDICIAL_NOTICE: "Notificação extrajudicial",
}


def _request_out(db: Session, requests) -> list[LegalRequestOut]:
    counts = moderation_dao.removals_by_request(db, [r.id for r in requests])
    result = []
    for request in requests:
        out = LegalRequestOut.model_validate(request)
        out.removals = counts.get(request.id, 0)
        result.append(out)
    return result


def list_legal_requests(
    db: Session, kind: LegalRequestKind | None, status: LegalRequestStatus | None
) -> list[LegalRequestOut]:
    return _request_out(db, moderation_dao.list_legal_requests(db, kind, status))


def create_legal_request(db: Session, payload: LegalRequestCreate, actor: User) -> LegalRequestOut:
    request = moderation_dao.create_legal_request(db, actor.id, **payload.model_dump())
    audit_log_service.log(
        db, actor, AuditLogAction.LEGAL_REQUEST_CREATE, None,
        f"{_KIND_LABELS[request.kind]} #{request.id} · {request.issuer}",
    )
    return _request_out(db, [request])[0]


def update_legal_request(
    db: Session, request_id: int, payload: LegalRequestUpdate, actor: User
) -> LegalRequestOut:
    request = moderation_dao.get_legal_request(db, request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada")
    for field, value in payload.model_dump().items():
        setattr(request, field, value)
    db.commit()
    db.refresh(request)
    audit_log_service.log(
        db, actor, AuditLogAction.LEGAL_REQUEST_UPDATE, None,
        f"{_KIND_LABELS[request.kind]} #{request.id} · {request.issuer}",
    )
    return _request_out(db, [request])[0]
