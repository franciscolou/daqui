"""Relatório anual de transparência (compromisso da seção 6 dos termos de uso,
na linha da tese do STF sobre o art. 19 do Marco Civil): números agregados de
um período, nunca conteúdo nem identidade de ninguém.

Fontes: denúncias (`Report`, que sobrevivem à eliminação do conteúdo),
registro de moderação (`ModerationAction`), log de auditoria (suspensões e
exclusões de conta), chamados de recurso (`SupportTicket.category`),
solicitações legais (`LegalRequest`) e eventos de anúncio válidos (`AdEvent`).
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import TRANSPARENCY_REPORT_TIMEZONE
from app.models.ad import AdEvent, AdEventType
from app.models.audit_log import AuditLog, AuditLogAction
from app.models.moderation import LegalRequest, ModerationAction
from app.models.report import Report, ReportTargetType
from app.models.support_ticket import (
    AppealOutcome,
    SupportTicket,
    SupportTicketCategory,
)
from app.schemas.transparency import (
    TransparencyAccounts,
    TransparencyAds,
    TransparencyAppeals,
    TransparencyLegalRequests,
    TransparencyRemovals,
    TransparencyReport,
    TransparencyReports,
)


def _bounds(start: date, end: date) -> tuple[datetime, datetime]:
    """[início do primeiro dia, início do dia seguinte ao último), no fuso do Brasil."""
    tz = ZoneInfo(TRANSPARENCY_REPORT_TIMEZONE)
    return (
        datetime.combine(start, time.min, tzinfo=tz),
        datetime.combine(end + timedelta(days=1), time.min, tzinfo=tz),
    )


def _grouped(db: Session, column, *filters) -> dict[str, int]:
    rows = db.query(column, func.count()).filter(*filters).group_by(column).all()
    return {str(key): count for key, count in rows if key is not None}


def build_report(db: Session, start: date, end: date) -> TransparencyReport:
    if end < start:
        raise HTTPException(status_code=400, detail="O fim do período vem antes do início")
    lo, hi = _bounds(start, end)

    in_reports = (Report.created_at >= lo, Report.created_at < hi)
    by_target = _grouped(db, Report.target_type, *in_reports)
    reports = TransparencyReports(
        total=sum(by_target.values()),
        by_target=by_target,
        by_reason=_grouped(db, Report.reason, *in_reports),
        by_status=_grouped(db, Report.status, *in_reports),
    )

    in_removals = (ModerationAction.removed_at >= lo, ModerationAction.removed_at < hi)
    by_content = _grouped(db, ModerationAction.content_type, *in_removals)
    removals = TransparencyRemovals(
        total=sum(by_content.values()),
        by_content_type=by_content,
        by_reason=_grouped(db, ModerationAction.reason, *in_removals),
        by_origin=_grouped(db, ModerationAction.origin, *in_removals),
        restored=db.query(ModerationAction)
        .filter(*in_removals, ModerationAction.restored_at.is_not(None))
        .count(),
        legal_holds=db.query(ModerationAction)
        .filter(*in_removals, ModerationAction.legal_hold.is_(True))
        .count(),
    )

    def audit_count(action: AuditLogAction) -> int:
        return (
            db.query(AuditLog)
            .filter(AuditLog.action == action, AuditLog.created_at >= lo, AuditLog.created_at < hi)
            .count()
        )

    accounts = TransparencyAccounts(
        suspended=audit_count(AuditLogAction.USER_SUSPEND),
        deleted=audit_count(AuditLogAction.USER_DELETE),
    )

    appeal_outcomes = _grouped(
        db,
        func.coalesce(SupportTicket.appeal_outcome, "pending"),
        SupportTicket.category == SupportTicketCategory.APPEAL,
        SupportTicket.created_at >= lo,
        SupportTicket.created_at < hi,
    )
    appeals = TransparencyAppeals(
        received=sum(appeal_outcomes.values()),
        reversed=appeal_outcomes.get(AppealOutcome.REVERSED, 0),
        upheld=appeal_outcomes.get(AppealOutcome.UPHELD, 0),
        pending=appeal_outcomes.get("pending", 0),
    )

    in_requests = (LegalRequest.received_on >= start, LegalRequest.received_on <= end)
    by_kind = _grouped(db, LegalRequest.kind, *in_requests)
    request_ids = [rid for (rid,) in db.query(LegalRequest.id).filter(*in_requests)]
    legal_requests = TransparencyLegalRequests(
        total=sum(by_kind.values()),
        by_kind=by_kind,
        by_subject=_grouped(db, LegalRequest.subject, *in_requests),
        by_status=_grouped(db, LegalRequest.status, *in_requests),
        removals=db.query(ModerationAction)
        .filter(ModerationAction.legal_request_id.in_(request_ids))
        .count()
        if request_ids
        else 0,
    )

    in_ads = (AdEvent.occurred_at >= lo, AdEvent.occurred_at < hi)
    impressions_by_format = _grouped(
        db, AdEvent.format, *in_ads, AdEvent.event_type == AdEventType.IMPRESSION
    )
    ads = TransparencyAds(
        campaigns=db.query(func.count(func.distinct(AdEvent.campaign_id)))
        .filter(*in_ads, AdEvent.event_type == AdEventType.IMPRESSION)
        .scalar()
        or 0,
        impressions=sum(impressions_by_format.values()),
        clicks=db.query(AdEvent).filter(*in_ads, AdEvent.event_type == AdEventType.CLICK).count(),
        impressions_by_format=impressions_by_format,
        reports=by_target.get(ReportTargetType.AD, 0),
    )

    return TransparencyReport(
        start=start,
        end=end,
        reports=reports,
        removals=removals,
        accounts=accounts,
        appeals=appeals,
        legal_requests=legal_requests,
        ads=ads,
    )
