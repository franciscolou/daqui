import { useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { canManageStaff, useAuth } from '../lib/auth';
import { fmtDay } from '../lib/format';
import {
  LEGAL_REQUEST_KIND_LABEL,
  LEGAL_REQUEST_STATUS_LABEL,
  LEGAL_REQUEST_SUBJECT_LABEL,
} from '../lib/labels';
import { LegalRequest } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { useDialogs } from '../ui/dialogs';
import { Badge, EmptyState, Field, LoadingState, Modal, Tabs } from '../ui/primitives';

// Ordens judiciais e notificações extrajudiciais recebidas. São a origem de
// remoções com essa natureza (ver ui/RemoveContentModal.tsx) e entram no
// relatório de transparência. Cadastrar e editar é de Administrador/Owner;
// moderadores só consultam.

const KIND_FILTERS = [
  { key: '', label: 'Todas' },
  { key: 'court_order', label: 'Ordens judiciais' },
  { key: 'extrajudicial_notice', label: 'Notificações extrajudiciais' },
];

const STATUS_FILTERS = [{ key: '', label: 'Todos os status' }].concat(
  Object.entries(LEGAL_REQUEST_STATUS_LABEL).map(([key, label]) => ({ key, label })),
);

function statusTone(status: string): 'green' | 'amber' | 'red' | 'neutral' {
  if (status === 'pending') return 'amber';
  if (status === 'complied' || status === 'partially_complied') return 'green';
  if (status === 'rejected' || status === 'contested') return 'red';
  return 'neutral';
}

export function LegalRequests() {
  const { me } = useAuth();
  const canEdit = canManageStaff(me?.staff_role);
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<LegalRequest | 'new' | null>(null);

  const list = useAsync<LegalRequest[]>(() => {
    const params = new URLSearchParams();
    if (kind) params.set('kind', kind);
    if (status) params.set('status', status);
    const qs = params.toString();
    return api.get<LegalRequest[]>(`/admin/moderation/legal-requests${qs ? `?${qs}` : ''}`);
  }, [kind, status]);

  return (
    <div>
      <div className="card-text" style={{ marginBottom: 14 }}>
        Registre aqui toda ordem judicial ou notificação extrajudicial recebida, mesmo as que não forem atendidas.
        Remoções motivadas por elas apontam para o registro correspondente, e os totais entram no relatório de
        transparência.
      </div>

      {canEdit && (
        <div className="actions" style={{ marginBottom: 14 }}>
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            Cadastrar solicitação
          </button>
        </div>
      )}

      <Tabs value={kind} options={KIND_FILTERS} onChange={setKind} />
      <Tabs value={status} options={STATUS_FILTERS} onChange={setStatus} />

      {list.loading && <LoadingState />}
      {!list.loading && list.error && <EmptyState>{list.error}</EmptyState>}
      {!list.loading && !list.error && (list.data ?? []).length === 0 && (
        <EmptyState>Nenhuma solicitação cadastrada.</EmptyState>
      )}

      {!list.loading &&
        (list.data ?? []).map((r) => (
          <div key={r.id} className="card">
            <div className="card-head">
              <div className="grow">
                <div className="card-title">
                  #{r.id} · {r.issuer}
                </div>
                <div className="card-sub">
                  {LEGAL_REQUEST_KIND_LABEL[r.kind]} · {LEGAL_REQUEST_SUBJECT_LABEL[r.subject] || r.subject}
                  {r.reference && <> · {r.reference}</>}
                </div>
              </div>
              <div className="card-when">Recebida em {fmtDay(r.received_on)}</div>
            </div>
            <div className="tag-row">
              <Badge tone={statusTone(r.status)}>{LEGAL_REQUEST_STATUS_LABEL[r.status] || r.status}</Badge>
              {r.removals > 0 && (
                <Badge tone="neutral">
                  {r.removals} {r.removals === 1 ? 'remoção' : 'remoções'}
                </Badge>
              )}
              {r.resolved_on && <span className="card-sub">Concluída em {fmtDay(r.resolved_on)}</span>}
            </div>
            {r.description && <div className="card-text">{r.description}</div>}
            {r.response && (
              <div className="reply-box">
                <div className="label">Providência adotada</div>
                <div className="content">{r.response}</div>
              </div>
            )}
            {canEdit && (
              <div className="actions" style={{ marginTop: 12 }}>
                <button type="button" className="btn ghost" onClick={() => setEditing(r)}>
                  Editar
                </button>
              </div>
            )}
          </div>
        ))}

      {editing && (
        <LegalRequestForm
          request={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void list.reload();
          }}
        />
      )}
    </div>
  );
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function LegalRequestForm({
  request,
  onClose,
  onSaved,
}: {
  request: LegalRequest | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialogs = useDialogs();
  const [form, setForm] = useState({
    kind: request?.kind ?? 'court_order',
    subject: request?.subject ?? 'removal',
    status: request?.status ?? 'pending',
    issuer: request?.issuer ?? '',
    reference: request?.reference ?? '',
    received_on: request?.received_on ?? today(),
    description: request?.description ?? '',
    response: request?.response ?? '',
    resolved_on: request?.resolved_on ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const submit = async () => {
    if (!form.issuer.trim()) {
      dialogs.alert('Informe quem enviou a solicitação.', 'Aviso');
      return;
    }
    setBusy(true);
    const body = { ...form, resolved_on: form.resolved_on || null };
    try {
      if (request) await api.put(`/admin/moderation/legal-requests/${request.id}`, body);
      else await api.post('/admin/moderation/legal-requests', body);
      onSaved();
    } catch (e) {
      dialogs.alert(errorMessage(e), 'Erro');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={request ? `Solicitação #${request.id}` : 'Cadastrar solicitação'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={submit}>
            Salvar
          </button>
        </>
      }
    >
      <div className="form-grid two">
        <Field label="Tipo">
          <select value={form.kind} onChange={set('kind')}>
            {Object.entries(LEGAL_REQUEST_KIND_LABEL).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Pedido">
          <select value={form.subject} onChange={set('subject')}>
            {Object.entries(LEGAL_REQUEST_SUBJECT_LABEL).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Quem enviou" hint="Vara ou juízo, órgão, escritório ou pessoa.">
        <input value={form.issuer} onChange={set('issuer')} maxLength={200} />
      </Field>
      <div className="form-grid two">
        <Field label="Processo ou protocolo">
          <input value={form.reference} onChange={set('reference')} maxLength={120} />
        </Field>
        <Field label="Recebida em">
          <input type="date" value={form.received_on} onChange={set('received_on')} />
        </Field>
      </div>
      <Field label="O que pede">
        <textarea rows={3} value={form.description} onChange={set('description')} />
      </Field>
      <div className="form-grid two">
        <Field label="Status">
          <select value={form.status} onChange={set('status')}>
            {Object.entries(LEGAL_REQUEST_STATUS_LABEL).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Concluída em">
          <input type="date" value={form.resolved_on} onChange={set('resolved_on')} />
        </Field>
      </div>
      <Field label="Providência adotada">
        <textarea rows={3} value={form.response} onChange={set('response')} />
      </Field>
    </Modal>
  );
}
