import { useEffect, useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { fmtDay } from '../lib/format';
import { LEGAL_REQUEST_KIND_LABEL, MODERATION_ORIGIN_LABEL, MODERATION_REASON_LABEL } from '../lib/labels';
import { LegalRequest, ModerationContentType } from '../lib/types';
import { useDialogs } from './dialogs';
import { Field, Modal } from './primitives';

// Remover um post ou comentário exige motivo e origem padronizados: é o que
// vai para o registro de moderação (sem o conteúdo) e alimenta o relatório de
// transparência. Origem judicial/extrajudicial exige a solicitação cadastrada
// em "Solicitações legais".

const LEGAL_ORIGIN_KIND: Record<string, string> = {
  court_order: 'court_order',
  extrajudicial_notice: 'extrajudicial_notice',
};

export function RemoveContentModal({
  contentType,
  contentId,
  defaultReason = 'other',
  defaultOrigin = 'proactive',
  reportId,
  onClose,
  onRemoved,
}: {
  contentType: ModerationContentType;
  contentId: number;
  defaultReason?: string;
  defaultOrigin?: string;
  reportId?: number;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const dialogs = useDialogs();
  const [reason, setReason] = useState(defaultReason);
  const [origin, setOrigin] = useState(defaultOrigin);
  const [requests, setRequests] = useState<LegalRequest[] | null>(null);
  const [requestId, setRequestId] = useState('');
  const [legalHold, setLegalHold] = useState(false);
  const [busy, setBusy] = useState(false);

  const legalKind = LEGAL_ORIGIN_KIND[origin];

  useEffect(() => {
    if (!legalKind || requests) return;
    api
      .get<LegalRequest[]>('/admin/moderation/legal-requests')
      .then(setRequests)
      .catch(() => setRequests([]));
  }, [legalKind, requests]);

  const options = (requests ?? []).filter((r) => r.kind === legalKind);
  const label = contentType === 'post' ? 'post' : 'comentário';

  const submit = async () => {
    if (legalKind && !requestId) {
      dialogs.alert(`Escolha a ${LEGAL_REQUEST_KIND_LABEL[legalKind].toLowerCase()} que motivou a remoção.`, 'Aviso');
      return;
    }
    setBusy(true);
    try {
      await api.del(`/admin/${contentType === 'post' ? 'posts' : 'comments'}/${contentId}`, {
        reason,
        origin,
        report_id: reportId ?? null,
        legal_request_id: legalKind ? Number(requestId) : null,
        legal_hold: legalKind ? legalHold : false,
      });
      onRemoved();
    } catch (e) {
      dialogs.alert(errorMessage(e), 'Erro');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Remover ${label}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn danger" disabled={busy} onClick={submit}>
            Mover para a lixeira
          </button>
        </>
      }
    >
      <div className="card-sub" style={{ marginBottom: 14 }}>
        O {label} fica 60 dias na lixeira, onde pode ser restaurado, e depois é eliminado. O motivo e a origem
        ficam registrados sem o conteúdo, para o relatório de transparência.
      </div>
      <Field label="Motivo">
        <select value={reason} onChange={(e) => setReason(e.target.value)}>
          {Object.entries(MODERATION_REASON_LABEL).map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Origem">
        <select value={origin} onChange={(e) => setOrigin(e.target.value)}>
          {Object.entries(MODERATION_ORIGIN_LABEL)
            .filter(([key]) => key !== 'report' || reportId !== undefined || defaultOrigin === 'report')
            .map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
        </select>
      </Field>
      {legalKind && (
        <>
          <Field
            label={LEGAL_REQUEST_KIND_LABEL[legalKind]}
            hint={
              requests && options.length === 0
                ? 'Nenhuma cadastrada. Cadastre antes em "Solicitações legais".'
                : undefined
            }
          >
            <select value={requestId} onChange={(e) => setRequestId(e.target.value)} disabled={!requests}>
              <option value="">{requests ? 'Escolha…' : 'Carregando…'}</option>
              {options.map((r) => (
                <option key={r.id} value={r.id}>
                  #{r.id} · {r.issuer}
                  {r.reference ? ` · ${r.reference}` : ''} · {fmtDay(r.received_on)}
                </option>
              ))}
            </select>
          </Field>
          <label className="legal-hold-check">
            <input type="checkbox" checked={legalHold} onChange={(e) => setLegalHold(e.target.checked)} />
            Preservar o conteúdo (não eliminar após 60 dias enquanto durar a determinação)
          </label>
        </>
      )}
    </Modal>
  );
}
