import { useState } from 'react';
import { api } from '../lib/api';
import {
  LEGAL_REQUEST_KIND_LABEL,
  LEGAL_REQUEST_STATUS_LABEL,
  LEGAL_REQUEST_SUBJECT_LABEL,
  MODERATION_ORIGIN_LABEL,
  MODERATION_REASON_LABEL,
  REPORT_REASON_LABEL,
  REPORT_STATUS_LABEL,
  REPORT_TARGET_LABEL,
} from '../lib/labels';
import { TransparencyReport } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { CopyButton, EmptyState, Field, LoadingState, Stat, Tabs } from '../ui/primitives';

// Relatório anual de transparência (compromisso da seção 6 dos termos de uso).
// O backend só agrega números (GET /admin/moderation/transparency, só Owner);
// aqui eles viram painel e um texto pronto para publicar, em português e em
// inglês, na mesma marcação dos documentos legais (## seção, - item, | tabela |),
// com cada recorte numa tabela de quantidade e participação no total.

const FIRST_YEAR = 2026;

function yearOptions() {
  const current = new Date().getFullYear();
  const years = [];
  for (let y = current; y >= FIRST_YEAR; y--) years.push({ key: String(y), label: String(y) });
  return [...years, { key: 'custom', label: 'Outro período' }];
}

export function Transparency() {
  const lastYear = new Date().getFullYear() - 1;
  const [period, setPeriod] = useState(String(Math.max(lastYear, FIRST_YEAR)));
  const [customStart, setCustomStart] = useState(`${new Date().getFullYear()}-01-01`);
  const [customEnd, setCustomEnd] = useState(`${new Date().getFullYear()}-12-31`);
  const [lang, setLang] = useState<'pt' | 'en'>('pt');

  const start = period === 'custom' ? customStart : `${period}-01-01`;
  const end = period === 'custom' ? customEnd : `${period}-12-31`;

  const report = useAsync<TransparencyReport>(
    () => api.get<TransparencyReport>(`/admin/moderation/transparency?start=${start}&end=${end}`),
    [start, end],
  );

  const r = report.data;
  const text = r ? buildText(r, lang) : '';

  return (
    <div>
      <div className="card-text" style={{ marginBottom: 14 }}>
        Números agregados do período, sem conteúdo e sem identificar ninguém. Conteúdo removido conta mesmo depois
        de eliminado, porque o registro da remoção fica. Revise os números e publique o texto gerado abaixo.
      </div>

      <Tabs value={period} options={yearOptions()} onChange={setPeriod} />
      {period === 'custom' && (
        <div className="form-grid two" style={{ maxWidth: 420, marginBottom: 14 }}>
          <Field label="De">
            <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
          </Field>
          <Field label="Até">
            <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
          </Field>
        </div>
      )}

      {report.loading && <LoadingState />}
      {!report.loading && report.error && <EmptyState>{report.error}</EmptyState>}

      {!report.loading && r && (
        <>
          <div className="stats">
            <Stat value={fmt(r.reports.total)} label="denúncias recebidas" />
            <Stat value={fmt(r.removals.total)} label="conteúdos removidos" />
            <Stat value={fmt(r.accounts.suspended)} label="contas suspensas" />
            <Stat value={fmt(r.appeals.received)} label="recursos" />
            <Stat value={fmt(r.legal_requests.total)} label="solicitações legais" />
            <Stat value={fmt(r.ads.campaigns)} label="campanhas de anúncio" />
          </div>

          <div className="transparency-grid">
            <Breakdown title="Denúncias por alvo" data={r.reports.by_target} labels={REPORT_TARGET_LABEL} />
            <Breakdown title="Denúncias por motivo" data={r.reports.by_reason} labels={REPORT_REASON_LABEL} />
            <Breakdown title="Desfecho das denúncias" data={r.reports.by_status} labels={REPORT_STATUS_LABEL} />
            <Breakdown
              title="Remoções por motivo"
              data={r.removals.by_reason}
              labels={MODERATION_REASON_LABEL}
              footer={`${plural(r.removals.restored, 'restaurado', 'restaurados')} após revisão · ${plural(r.removals.legal_holds, 'preservado', 'preservados')}`}
            />
            <Breakdown title="Remoções por origem" data={r.removals.by_origin} labels={MODERATION_ORIGIN_LABEL} />
            <Breakdown
              title="Recursos"
              data={{ reversed: r.appeals.reversed, upheld: r.appeals.upheld, pending: r.appeals.pending }}
              labels={{ reversed: 'Aceitos', upheld: 'Negados', pending: 'Sem resposta' }}
            />
            <Breakdown
              title="Solicitações legais por tipo"
              data={r.legal_requests.by_kind}
              labels={LEGAL_REQUEST_KIND_LABEL}
              footer={`${plural(r.legal_requests.removals, 'conteúdo removido', 'conteúdos removidos')} por causa delas`}
            />
            <Breakdown
              title="Solicitações legais por situação"
              data={r.legal_requests.by_status}
              labels={LEGAL_REQUEST_STATUS_LABEL}
            />
            <Breakdown
              title="Anúncios, exibições por formato"
              data={r.ads.impressions_by_format}
              labels={AD_FORMAT_LABEL.pt}
              footer={`${plural(r.ads.clicks, 'clique', 'cliques')} · ${plural(r.ads.reports, 'denúncia', 'denúncias')} de anúncio`}
            />
          </div>

          <div className="card" style={{ marginTop: 18 }}>
            <div className="card-head">
              <div className="grow">
                <div className="card-title">Texto para publicar</div>
                <div className="card-sub">
                  Mesma marcação dos termos de uso. Confira os números antes de publicar.
                </div>
              </div>
              <CopyButton text={text} label="Copiar texto" icon className="btn primary" />
            </div>
            <Tabs
              value={lang}
              options={[
                { key: 'pt' as const, label: 'Português' },
                { key: 'en' as const, label: 'Inglês' },
              ]}
              onChange={setLang}
            />
            <pre className="transparency-text">{text}</pre>
          </div>
        </>
      )}
    </div>
  );
}

function fmt(n: number, lang: 'pt' | 'en' = 'pt'): string {
  return n.toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-US');
}

/** Participação no total, com uma casa decimal ("21,3%"). */
function pct(part: number, total: number, lang: 'pt' | 'en' = 'pt'): string {
  if (!total) return '—';
  const value = (part / total) * 100;
  return `${value.toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 1 })}%`;
}

function plural(n: number, one: string, many: string): string {
  return `${fmt(n)} ${n === 1 ? one : many}`;
}

function Breakdown({
  title,
  data,
  labels,
  footer,
}: {
  title: string;
  data: Record<string, number>;
  labels: Record<string, string>;
  footer?: string;
}) {
  const rows = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  return (
    <div className="card transparency-card">
      <div className="card-title">{title}</div>
      {rows.length === 0 ? (
        <div className="card-sub" style={{ marginTop: 8 }}>
          Nada no período.
        </div>
      ) : (
        <table className="transparency-table">
          <tbody>
            {rows.map(([key, count]) => (
              <tr key={key}>
                <td>{labels[key] || key}</td>
                <td>{fmt(count)}</td>
                <td className="pct">{pct(count, total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {footer && <div className="card-sub" style={{ marginTop: 8 }}>{footer}</div>}
    </div>
  );
}

// ── Texto publicável ─────────────────────────────────────────────────
// Rótulos em inglês só para o texto (o painel é todo em português).

const AD_FORMAT_LABEL = {
  pt: {
    post: 'Feed',
    map: 'Mapa',
    conversation: 'Mensagens',
    notification: 'Novidades',
    search_poster: 'Busca',
  } as Record<string, string>,
  en: {
    post: 'Feed',
    map: 'Map',
    conversation: 'Messages',
    notification: 'Updates',
    search_poster: 'Search',
  } as Record<string, string>,
};

const EN = {
  target: { post: 'Posts', comment: 'Comments', user: 'Profiles', ad: 'Ads' } as Record<string, string>,
  reportReason: {
    offensive: 'Offensive content',
    wrong_category: 'Wrong category',
    spam: 'Spam',
    harmful: 'Harmful content',
    fake: 'Fake account',
    not_neighbor: 'Not a resident of the neighborhood',
    harmful_person: 'Harmful behavior',
  } as Record<string, string>,
  reason: {
    illegal: 'Illegal content',
    hate: 'Discrimination, hate or incitement to violence',
    harassment: 'Offense, defamation or harassment',
    scam: 'Scam or fraud',
    spam: 'Spam',
    privacy: 'Privacy or image rights of others',
    impersonation: 'Impersonation',
    malware: 'Viruses or malicious software',
    wrong_category: 'Wrong category',
    other: 'Other reasons',
  } as Record<string, string>,
  origin: {
    report: 'User reports',
    proactive: 'Moderation team initiative',
    court_order: 'Court orders',
    extrajudicial_notice: 'Extrajudicial notices',
  } as Record<string, string>,
  subject: {
    removal: 'Content removal',
    data_disclosure: 'Disclosure of data',
    preservation: 'Preservation of content or data',
    other: 'Other requests',
  } as Record<string, string>,
  status: {
    pending: 'Pending',
    complied: 'Complied with',
    partially_complied: 'Partially complied with',
    contested: 'Contested',
    rejected: 'Not complied with',
  } as Record<string, string>,
};

const PT_TARGET: Record<string, string> = { post: 'Publicações', comment: 'Comentários', user: 'Perfis', ad: 'Anúncios' };
const PT_REPORT_REASON: Record<string, string> = {
  offensive: 'Conteúdo ofensivo ou de ódio',
  wrong_category: 'Categoria errada',
  spam: 'Spam',
  harmful: 'Conteúdo nocivo à comunidade',
  fake: 'Conta falsa',
  not_neighbor: 'Pessoa que não reside no bairro',
  harmful_person: 'Comportamento nocivo à comunidade',
};
const PT_ORIGIN: Record<string, string> = {
  report: 'Denúncias de usuários',
  proactive: 'Iniciativa da moderação',
  court_order: 'Ordens judiciais',
  extrajudicial_notice: 'Notificações extrajudiciais',
};

function day(iso: string, lang: 'pt' | 'en'): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** Recorte em tabela, maior primeiro, com a linha de total no fim. */
function table(
  data: Record<string, number>,
  labels: Record<string, string>,
  columns: [string, string],
  empty: string,
  lang: 'pt' | 'en',
): string[] {
  const rows = Object.entries(data)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) return [empty, ''];
  const total = rows.reduce((sum, [, n]) => sum + n, 0);
  const share = lang === 'pt' ? '% do total' : '% of total';
  return [
    `| ${columns[0]} | ${columns[1]} | ${share} |`,
    '| --- | --- | --- |',
    ...rows.map(([key, n]) => `| ${labels[key] || key} | ${fmt(n, lang)} | ${pct(n, total, lang)} |`),
    `| Total | ${fmt(total, lang)} | 100% |`,
    '',
  ];
}

function buildText(r: TransparencyReport, lang: 'pt' | 'en'): string {
  const n = (v: number) => fmt(v, lang);
  const posts = r.removals.by_content_type.post ?? 0;
  const comments = r.removals.by_content_type.comment ?? 0;
  const court = r.legal_requests.by_kind.court_order ?? 0;
  const notices = r.legal_requests.by_kind.extrajudicial_notice ?? 0;

  if (lang === 'pt') {
    const statusPt = { reviewed: 'Analisadas com providência', dismissed: 'Descartadas', pending: 'Aguardando análise' };
    return [
      `Este relatório de transparência apresenta os números da moderação do Daqui no período de ${day(r.start, 'pt')} a ${day(r.end, 'pt')}. Os dados são agregados e não identificam nenhum usuário.`,
      '',
      '## 1. Denúncias recebidas',
      '',
      `No período, recebemos ${n(r.reports.total)} denúncias de usuários.`,
      '',
      ...table(r.reports.by_target, PT_TARGET, ['Tipo de conteúdo', 'Denúncias'], 'Nenhuma denúncia no período.', 'pt'),
      ...table(r.reports.by_reason, PT_REPORT_REASON, ['Motivo da denúncia', 'Denúncias'], 'Nenhuma denúncia no período.', 'pt'),
      ...table(r.reports.by_status, statusPt, ['Desfecho', 'Denúncias'], 'Nenhuma denúncia no período.', 'pt'),
      '## 2. Conteúdos removidos',
      '',
      `A moderação removeu ${n(r.removals.total)} conteúdos, sendo ${n(posts)} publicações e ${n(comments)} comentários. Desses, ${n(r.removals.restored)} foram restaurados após nova análise.`,
      '',
      ...table(r.removals.by_reason, MODERATION_REASON_LABEL, ['Motivo da remoção', 'Remoções'], 'Nenhuma remoção no período.', 'pt'),
      ...table(r.removals.by_origin, PT_ORIGIN, ['Origem', 'Remoções'], 'Nenhuma remoção no período.', 'pt'),
      '## 3. Contas',
      '',
      `- Contas suspensas, ${n(r.accounts.suspended)}`,
      `- Contas excluídas pela moderação, ${n(r.accounts.deleted)}`,
      '',
      '## 4. Pedidos de revisão',
      '',
      `Recebemos ${n(r.appeals.received)} pedidos de revisão de remoções ou suspensões. ${n(r.appeals.reversed)} foram aceitos, com a medida revertida, ${n(r.appeals.upheld)} foram negados e ${n(r.appeals.pending)} aguardavam resposta ao fim do período.`,
      '',
      '## 5. Ordens judiciais e notificações extrajudiciais',
      '',
      `Recebemos ${n(r.legal_requests.total)} solicitações, sendo ${n(court)} ordens judiciais e ${n(notices)} notificações extrajudiciais. Em decorrência delas, ${n(r.legal_requests.removals)} conteúdos foram removidos.`,
      '',
      ...table(r.legal_requests.by_subject, LEGAL_REQUEST_SUBJECT_LABEL, ['Pedido', 'Solicitações'], 'Nenhuma solicitação no período.', 'pt'),
      ...table(r.legal_requests.by_status, LEGAL_REQUEST_STATUS_LABEL, ['Situação', 'Solicitações'], 'Nenhuma solicitação no período.', 'pt'),
      '## 6. Anúncios',
      '',
      `Foram veiculadas ${n(r.ads.campaigns)} campanhas de anúncio, com ${n(r.ads.impressions)} exibições e ${n(r.ads.clicks)} cliques. Recebemos ${n(r.ads.reports)} denúncias de anúncios.`,
      '',
      ...table(r.ads.impressions_by_format, AD_FORMAT_LABEL.pt, ['Formato', 'Exibições'], 'Nenhuma exibição no período.', 'pt'),
    ]
      .join('\n')
      .trimEnd() + '\n';
  }

  const statusEn = { reviewed: 'Reviewed with action taken', dismissed: 'Dismissed', pending: 'Awaiting review' };
  return [
    `This transparency report presents Daqui's moderation figures for the period from ${day(r.start, 'en')} to ${day(r.end, 'en')}. The data is aggregated and does not identify any user.`,
    '',
    '## 1. Reports received',
    '',
    `During the period, we received ${n(r.reports.total)} reports from users.`,
    '',
    ...table(r.reports.by_target, EN.target, ['Type of content', 'Reports'], 'No reports during the period.', 'en'),
    ...table(r.reports.by_reason, EN.reportReason, ['Reason for report', 'Reports'], 'No reports during the period.', 'en'),
    ...table(r.reports.by_status, statusEn, ['Outcome', 'Reports'], 'No reports during the period.', 'en'),
    '## 2. Content removed',
    '',
    `The moderation team removed ${n(r.removals.total)} items of content, of which ${n(posts)} were posts and ${n(comments)} were comments. Of these, ${n(r.removals.restored)} were restored after further review.`,
    '',
    ...table(r.removals.by_reason, EN.reason, ['Reason for removal', 'Removals'], 'No removals during the period.', 'en'),
    ...table(r.removals.by_origin, EN.origin, ['Origin', 'Removals'], 'No removals during the period.', 'en'),
    '## 3. Accounts',
    '',
    `- Accounts suspended, ${n(r.accounts.suspended)}`,
    `- Accounts deleted by the moderation team, ${n(r.accounts.deleted)}`,
    '',
    '## 4. Review requests',
    '',
    `We received ${n(r.appeals.received)} requests to review removals or suspensions. ${n(r.appeals.reversed)} were accepted and the measure was reversed, ${n(r.appeals.upheld)} were denied and ${n(r.appeals.pending)} were awaiting a response at the end of the period.`,
    '',
    '## 5. Court orders and extrajudicial notices',
    '',
    `We received ${n(r.legal_requests.total)} requests, of which ${n(court)} were court orders and ${n(notices)} were extrajudicial notices. As a result, ${n(r.legal_requests.removals)} items of content were removed.`,
    '',
    ...table(r.legal_requests.by_subject, EN.subject, ['Request', 'Requests'], 'No requests during the period.', 'en'),
    ...table(r.legal_requests.by_status, EN.status, ['Status', 'Requests'], 'No requests during the period.', 'en'),
    '## 6. Ads',
    '',
    `${n(r.ads.campaigns)} ad campaigns were displayed, with ${n(r.ads.impressions)} impressions and ${n(r.ads.clicks)} clicks. We received ${n(r.ads.reports)} reports about ads.`,
    '',
    ...table(r.ads.impressions_by_format, AD_FORMAT_LABEL.en, ['Format', 'Impressions'], 'No impressions during the period.', 'en'),
  ]
    .join('\n')
    .trimEnd() + '\n';
}
