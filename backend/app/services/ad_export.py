"""Exportação dos resultados de campanha pro próprio anunciante (CSV/PDF).

Só formatação — recebe os mesmos schemas que o painel do anunciante já
consome (`MyCampaignOut` de uma campanha, `GlobalAnalyticsOut` do "Meus
anúncios"), então o arquivo bate exatamente com o que a tela mostra. Quem
autoriza (token da campanha / e-mail) é o service de anúncios, não este módulo.

CSV: separador `;` e BOM UTF-8 — é o que o Excel em pt-BR abre direto em
colunas e com acentuação certa. PDF: fpdf2 com fonte core (Helvetica), que só
cobre latin-1 — texto livre (título de criativo, insights) passa por
`_latin1` pra não quebrar com emoji/travessão.
"""

import csv
import io
from datetime import datetime
from enum import StrEnum

from fastapi import HTTPException
from fpdf import FPDF, FontFace

from app.models.ad import AdCampaignStatus, AdFormat
from app.schemas.ad import AnalyticsBucket, GlobalAnalyticsOut, MyCampaignOut


class ExportFormat(StrEnum):
    CSV = "csv"
    PDF = "pdf"


_STATUS_LABELS = {
    AdCampaignStatus.AWAITING_CONTENT: "Aguardando conteúdo",
    AdCampaignStatus.PENDING_PAYMENT: "Aguardando pagamento",
    AdCampaignStatus.ACTIVE: "Ativa",
    AdCampaignStatus.PAUSED: "Pausada",
    AdCampaignStatus.EXPIRED: "Encerrada",
    AdCampaignStatus.REJECTED: "Rejeitada",
}

_FORMAT_LABELS = {
    AdFormat.POST: "Feed",
    AdFormat.MAP: "Mapa",
    AdFormat.CONVERSATION: "Mensagens",
    AdFormat.NOTIFICATION: "Novidades",
    "search_poster": "Busca",
}

# Uma "tabela" = título da seção + cabeçalho + linhas. Mesma estrutura serve
# pros dois formatos de saída.
Section = tuple[str, list[str], list[list[str]]]


def _money(cents: float | None) -> str:
    if cents is None:
        return "-"
    value = f"{cents / 100:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {value}"


def _pct(ratio: float) -> str:
    return f"{ratio * 100:.2f}%".replace(".", ",")


def _date(dt: datetime | None) -> str:
    return dt.strftime("%d/%m/%Y") if dt else "-"


def _status(status: str) -> str:
    return _STATUS_LABELS.get(status, str(status))


def _formats(formats: list) -> str:
    return ", ".join(_FORMAT_LABELS.get(f, str(f)) for f in formats)


def _bucket_rows(buckets: list[AnalyticsBucket]) -> list[list[str]]:
    return [[b.key, str(b.impressions), str(b.clicks), _pct(b.ctr)] for b in buckets]


_BUCKET_HEADER = ["Impressões", "Cliques", "CTR"]


def _campaign_title(campaign: MyCampaignOut) -> str:
    default = next((c for c in campaign.creatives if c.format is None), None)
    creative = default or (campaign.creatives[0] if campaign.creatives else None)
    return creative.title if creative and creative.title else f"Campanha #{campaign.id}"


def _single_campaign_sections(campaign: MyCampaignOut) -> tuple[str, list[Section]]:
    title = _campaign_title(campaign)
    s = campaign.analytics.summary
    sections: list[Section] = [
        (
            "Resumo",
            ["Campo", "Valor"],
            [
                ["Campanha", title],
                ["Anunciante", campaign.advertiser_name],
                ["Status", _status(campaign.status)],
                ["Formatos", _formats(campaign.formats)],
                ["Período", f"{_date(campaign.starts_at)} a {_date(campaign.ends_at)}"],
                ["Investimento", _money(campaign.price_cents)],
                ["Impressões", str(s.impressions)],
                ["Cliques", str(s.clicks)],
                ["CTR", _pct(s.ctr)],
                ["Custo por clique", _money(s.cpc_cents)],
                ["Custo por mil impressões", _money(s.cpm_cents)],
            ],
        ),
        ("Resultados por período", ["Período", *_BUCKET_HEADER], _bucket_rows(campaign.analytics.buckets)),
    ]
    if campaign.analytics.actions:
        sections.append(
            ("Ações", ["Ação", "Total"], [[k, str(v)] for k, v in campaign.analytics.actions.items()])
        )
    if len(campaign.history) > 1:
        sections.append(
            (
                "Histórico de renovações",
                ["Início", "Fim", "Status", "Impressões", "Cliques", "Investimento"],
                [
                    [
                        _date(h.starts_at),
                        _date(h.ends_at),
                        _status(h.status),
                        str(h.impressions_count),
                        str(h.clicks_count),
                        _money(h.price_cents),
                    ]
                    for h in campaign.history
                ],
            )
        )
    return title, sections


def _campaigns_sections(analytics: GlobalAnalyticsOut) -> tuple[str, list[Section]]:
    s = analytics.summary
    period = (
        f"{_date(analytics.date_from)} a {_date(analytics.date_to)}"
        if analytics.date_from or analytics.date_to
        else "Todo o período"
    )
    sections: list[Section] = [
        (
            "Resumo",
            ["Campo", "Valor"],
            [
                ["Período", period],
                ["Campanhas", str(s.campaigns_count)],
                ["Campanhas ativas", str(s.active_campaigns)],
                ["Impressões", str(s.impressions)],
                ["Cliques", str(s.clicks)],
                ["CTR", _pct(s.ctr)],
                ["Investimento", _money(s.revenue_cents)],
                ["Custo por clique", _money(s.cpc_cents)],
                ["Custo por mil impressões", _money(s.cpm_cents)],
            ],
        ),
        (
            "Campanhas",
            ["Campanha", "Status", "Formatos", "Investimento", *_BUCKET_HEADER],
            [
                [
                    c.title,
                    _status(c.status),
                    _formats(c.formats),
                    _money(c.price_cents),
                    str(c.impressions),
                    str(c.clicks),
                    _pct(c.ctr),
                ]
                for c in analytics.campaigns
            ],
        ),
        ("Resultados por dia", ["Dia", *_BUCKET_HEADER], _bucket_rows(analytics.timeseries)),
        (
            "Resultados por formato",
            ["Formato", *_BUCKET_HEADER],
            [[_FORMAT_LABELS.get(row[0], row[0]), *row[1:]] for row in _bucket_rows(analytics.by_format)],
        ),
    ]
    if analytics.insights:
        sections.append(("Insights", ["Insight"], [[i] for i in analytics.insights]))
    return "Meus anúncios", sections


def _to_csv(title: str, sections: list[Section]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")
    writer.writerow([title])
    writer.writerow([f"Gerado em {datetime.now().strftime('%d/%m/%Y %H:%M')}"])
    for name, header, rows in sections:
        writer.writerow([])
        writer.writerow([name])
        writer.writerow(header)
        writer.writerows(rows)
    return ("﻿" + buf.getvalue()).encode("utf-8")


def _latin1(text: str) -> str:
    return (
        text.replace("—", "-").replace("–", "-").replace("•", "-")
        .encode("latin-1", "replace").decode("latin-1")
    )


def _to_pdf(title: str, sections: list[Section]) -> bytes:
    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 10, _latin1(f"Daqui Anúncios - {title}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(110, 110, 110)
    pdf.cell(0, 6, _latin1(f"Gerado em {datetime.now().strftime('%d/%m/%Y %H:%M')}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0, 0, 0)
    for name, header, rows in sections:
        pdf.ln(4)
        pdf.set_font("Helvetica", "B", 12)
        pdf.cell(0, 8, _latin1(name), new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", "", 9)
        if not rows:
            pdf.set_text_color(110, 110, 110)
            pdf.cell(0, 6, "Sem dados no período.", new_x="LMARGIN", new_y="NEXT")
            pdf.set_text_color(0, 0, 0)
            continue
        with pdf.table(
            headings_style=FontFace(emphasis="BOLD", fill_color=(236, 253, 243)),
            line_height=6,
            text_align="LEFT",
            first_row_as_headings=True,
        ) as table:
            for row in [header, *rows]:
                r = table.row()
                for value in row:
                    r.cell(_latin1(value))
    return bytes(pdf.output())


def _render(fmt: ExportFormat, title: str, sections: list[Section], slug: str) -> tuple[bytes, str, str]:
    stamp = datetime.now().strftime("%Y%m%d")
    if fmt == ExportFormat.CSV:
        return _to_csv(title, sections), "text/csv; charset=utf-8", f"{slug}-{stamp}.csv"
    if fmt == ExportFormat.PDF:
        return _to_pdf(title, sections), "application/pdf", f"{slug}-{stamp}.pdf"
    raise HTTPException(status_code=400, detail="Formato inválido (use csv ou pdf)")


def export_campaign(campaign: MyCampaignOut, fmt: ExportFormat) -> tuple[bytes, str, str]:
    """(conteúdo, media type, nome do arquivo) de uma campanha."""
    title, sections = _single_campaign_sections(campaign)
    return _render(fmt, title, sections, f"daqui-campanha-{campaign.id}")


def export_campaigns(analytics: GlobalAnalyticsOut, fmt: ExportFormat) -> tuple[bytes, str, str]:
    """(conteúdo, media type, nome do arquivo) do agregado "Meus anúncios"."""
    title, sections = _campaigns_sections(analytics)
    return _render(fmt, title, sections, "daqui-meus-anuncios")
