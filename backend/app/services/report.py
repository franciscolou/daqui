from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core.uploads import save_upload_media
from app.daos import ad as ad_dao
from app.daos import comment as comment_dao
from app.daos import post as post_dao
from app.daos import report as report_dao
from app.daos import user as user_dao
from app.models.ad import AdCampaign, AdFormat
from app.models.audit_log import AuditLogAction
from app.models.report import (
    REASONS_BY_TARGET,
    Report,
    ReportStatus,
    ReportTargetType,
)
from app.models.user import User
from app.schemas.attachment import AttachmentItem
from app.schemas.comment import CommentOut
from app.schemas.post import PostOut
from app.schemas.report import (
    ReportAdminOut,
    ReportCreate,
    ReportedAdOut,
    ReportOut,
    ReportStats,
)
from app.schemas.user import UserPublic
from app.services import audit_log as audit_log_service


def upload_attachment(user: User, base_url: str, file: UploadFile) -> AttachmentItem:
    url, media_type = save_upload_media(base_url, file, prefix=f"report_{user.id}")
    return AttachmentItem(url=url, type=media_type)


def submit(db: Session, user: User, payload: ReportCreate) -> ReportOut:
    reasons = REASONS_BY_TARGET.get(payload.target_type)
    if reasons is None or payload.reason not in reasons:
        raise HTTPException(status_code=400, detail="Motivo inválido para este tipo de denúncia")

    if payload.target_type == ReportTargetType.POST:
        target = post_dao.get_by_id(db, payload.target_id)
    elif payload.target_type == ReportTargetType.COMMENT:
        target = comment_dao.get_by_id(db, payload.target_id)
    elif payload.target_type == ReportTargetType.AD:
        target = ad_dao.get_campaign(db, payload.target_id)
    else:
        target = user_dao.get_by_id(db, payload.target_id)
    if not target:
        raise HTTPException(status_code=404, detail="Conteúdo denunciado não encontrado")

    attachments = [a.model_dump() for a in payload.attachments]
    report = report_dao.create(
        db,
        user.id,
        payload.target_type,
        payload.target_id,
        payload.reason,
        payload.comment,
        attachments,
    )
    return ReportOut.model_validate(report)


# ── Moderação ─────────────────────────────────────────────────────────
def _reported_ad_out(campaign: AdCampaign) -> ReportedAdOut:
    creative = ad_dao.pick_creative(campaign, AdFormat.POST)
    return ReportedAdOut(
        id=campaign.id,
        status=campaign.status,
        advertiser_name=campaign.advertiser_name,
        advertiser_email=campaign.advertiser_email,
        title=creative.title if creative else "",
        content=creative.content if creative else "",
        image_url=creative.image_url if creative else None,
        video_url=creative.video_url if creative else None,
        target_url=creative.target_url if creative else "",
        linked_user_id=creative.linked_user_id if creative else None,
    )


def _admin_out(report: Report) -> ReportAdminOut:
    out = ReportAdminOut.model_validate(report)
    out.reporter = UserPublic.model_validate(report.reporter)
    out.post = PostOut.model_validate(report.post) if report.post else None
    out.comment_target = CommentOut.model_validate(report.comment_target) if report.comment_target else None
    out.reported_user = UserPublic.model_validate(report.reported_user) if report.reported_user else None
    out.ad = _reported_ad_out(report.ad_campaign) if report.ad_campaign else None
    target = report.post or report.comment_target
    out.target_removed = bool(target and target.moderation_deleted_at is not None)
    return out


def _affected_user_id(report: Report) -> int | None:
    """Usuário afetado pela denúncia: o autor do conteúdo (ou o perfil denunciado).
    Pra anúncio vinculado a uma conta do Daqui (ver `AdCreative.linked_user_id`),
    é essa conta; sem vínculo, não há usuário afetado."""
    if report.target_type == ReportTargetType.POST:
        return report.post.author_id if report.post else None
    if report.target_type == ReportTargetType.COMMENT:
        return report.comment_target.author_id if report.comment_target else None
    if report.target_type == ReportTargetType.USER:
        return report.reported_user_id
    if report.target_type == ReportTargetType.AD:
        if not report.ad_campaign:
            return None
        creative = ad_dao.pick_creative(report.ad_campaign, AdFormat.POST)
        return creative.linked_user_id if creative else None
    return None


def admin_list(
    db: Session,
    status: ReportStatus | None,
    target_type: ReportTargetType | None,
    page: int,
    page_size: int,
) -> list[ReportAdminOut]:
    offset = (page - 1) * page_size
    reports = report_dao.list_all(db, status, target_type, offset, page_size)
    return [_admin_out(r) for r in reports]


def admin_stats(db: Session) -> ReportStats:
    return ReportStats(
        total=report_dao.count(db, None, None),
        pending=report_dao.count(db, ReportStatus.PENDING, None),
    )


def admin_set_status(
    db: Session, report_id: int, status: ReportStatus, moderator: User
) -> ReportAdminOut:
    report = report_dao.get_by_id(db, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Denúncia não encontrada")
    affected = _affected_user_id(report)
    detail = f"Denúncia #{report.id} ({report.reason})"
    report = report_dao.set_status(db, report, status)
    if status == ReportStatus.REVIEWED:
        audit_log_service.log(db, moderator, AuditLogAction.REPORT_RESOLVE, affected, detail)
    elif status == ReportStatus.DISMISSED:
        audit_log_service.log(db, moderator, AuditLogAction.REPORT_DISMISS, affected, detail)
    return _admin_out(report)


def admin_delete(db: Session, report_id: int, moderator: User) -> None:
    report = report_dao.get_by_id(db, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Denúncia não encontrada")
    affected = _affected_user_id(report)
    detail = f"Denúncia #{report.id} ({report.reason})"
    report_dao.delete(db, report)
    audit_log_service.log(db, moderator, AuditLogAction.REPORT_DELETE, affected, detail)
