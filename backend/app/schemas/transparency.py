from datetime import date

from pydantic import BaseModel


class TransparencyReports(BaseModel):
    total: int
    by_target: dict[str, int]
    by_reason: dict[str, int]
    by_status: dict[str, int]


class TransparencyRemovals(BaseModel):
    total: int
    by_content_type: dict[str, int]
    by_reason: dict[str, int]
    by_origin: dict[str, int]
    # Das remoções do período, quantas foram desfeitas depois de revisão.
    restored: int
    legal_holds: int


class TransparencyAccounts(BaseModel):
    suspended: int
    deleted: int


class TransparencyAppeals(BaseModel):
    received: int
    reversed: int
    upheld: int
    pending: int


class TransparencyLegalRequests(BaseModel):
    total: int
    by_kind: dict[str, int]
    by_subject: dict[str, int]
    by_status: dict[str, int]
    # Conteúdos removidos por causa das solicitações recebidas no período.
    removals: int


class TransparencyAds(BaseModel):
    # Campanhas com pelo menos uma impressão válida no período.
    campaigns: int
    impressions: int
    clicks: int
    impressions_by_format: dict[str, int]
    # Denúncias de anúncio recebidas no período (também em reports.by_target).
    reports: int


class TransparencyReport(BaseModel):
    start: date
    end: date
    reports: TransparencyReports
    removals: TransparencyRemovals
    accounts: TransparencyAccounts
    appeals: TransparencyAppeals
    legal_requests: TransparencyLegalRequests
    ads: TransparencyAds
