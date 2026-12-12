import { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { fmtDate } from '../lib/format';
import { DiffHunk, diffLines, normalizeText, splitLines } from '../lib/lineDiff';
import { LegalAdminDoc, LegalKind } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { useDialogs } from '../ui/dialogs';
import { Badge, CopyButton, EmptyState, LoadingState, Tabs } from '../ui/primitives';

// Configurações do Daqui (só Owner). Por ora, os termos de uso e a política
// de privacidade que o app mostra (GET /legal/{kind}). O fluxo de edição é em
// dois passos: primeiro o português; ao concluir, o painel mostra os trechos
// alterados (parágrafos inteiros, ver lib/lineDiff.ts) para copiar e levar ao
// tradutor, e só então libera o inglês. Salvar exige que o inglês também
// tenha mudado, para as duas versões nunca ficarem descasadas.

const KIND_OPTIONS: { key: LegalKind; label: string }[] = [
  { key: 'terms', label: 'Termos de uso' },
  { key: 'privacy', label: 'Política de privacidade' },
];

export function Settings() {
  const dialogs = useDialogs();
  const [kind, setKind] = useState<LegalKind>('terms');
  // Rascunho não salvo no documento aberto, para avisar antes de trocar de aba.
  const dirty = useRef(false);

  const switchKind = async (next: LegalKind) => {
    if (next === kind) return;
    if (dirty.current) {
      const ok = await dialogs.confirm('As alterações que você ainda não salvou neste documento serão perdidas.', {
        title: 'Descartar alterações?',
        confirmLabel: 'Descartar',
      });
      if (!ok) return;
    }
    dirty.current = false;
    setKind(next);
  };

  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 6 }}>
        Documentos legais
      </div>
      <Tabs value={kind} options={KIND_OPTIONS} onChange={switchKind} />
      <LegalDocument key={kind} kind={kind} onDirtyChange={(value) => (dirty.current = value)} />
    </div>
  );
}

function LegalDocument({ kind, onDirtyChange }: { kind: LegalKind; onDirtyChange: (dirty: boolean) => void }) {
  const doc = useAsync<LegalAdminDoc>(() => api.get<LegalAdminDoc>(`/admin/legal/${kind}`), [kind]);

  if (doc.loading) return <LoadingState />;
  if (doc.error || !doc.data) return <EmptyState>{doc.error || 'Não foi possível carregar o documento.'}</EmptyState>;
  // A chave remonta o editor depois de salvar, já partindo da versão nova.
  return (
    <LegalEditor
      key={doc.data.updated_at}
      kind={kind}
      doc={doc.data}
      onDirtyChange={onDirtyChange}
      onSaved={doc.reload}
    />
  );
}

function LegalEditor({
  kind,
  doc,
  onDirtyChange,
  onSaved,
}: {
  kind: LegalKind;
  doc: LegalAdminDoc;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const dialogs = useDialogs();
  const origPt = useMemo(() => normalizeText(doc.content_pt), [doc.content_pt]);
  const origEn = useMemo(() => normalizeText(doc.content_en), [doc.content_en]);
  const [pt, setPt] = useState(origPt);
  const [en, setEn] = useState(origEn);
  const [step, setStep] = useState<'pt' | 'en'>('pt');
  const [saving, setSaving] = useState(false);
  const enRef = useRef<HTMLTextAreaElement>(null);

  const ptChanged = normalizeText(pt) !== origPt;
  const enChanged = normalizeText(en) !== origEn;

  useEffect(() => {
    onDirtyChange(ptChanged || enChanged);
  }, [ptChanged, enChanged, onDirtyChange]);

  const hunks = useMemo(
    () => (step === 'en' && ptChanged ? diffLines(origPt, normalizeText(pt)) : []),
    [step, ptChanged, origPt, pt],
  );

  // Com o mesmo número de linhas nos dois idiomas (estrutura espelhada, como
  // nos textos padrão), dá para apontar o trecho correspondente em inglês.
  const oldPtLines = useMemo(() => splitLines(origPt), [origPt]);
  const oldEnLines = useMemo(() => splitLines(origEn), [origEn]);
  const aligned = oldPtLines.length === oldEnLines.length;

  const toTranslate = hunks.filter((h) => h.newLines.length > 0);
  const copyAll = toTranslate.map((h) => h.newLines.join('\n')).join('\n\n');

  // Leva o editor em inglês até o trecho correspondente a um trecho alterado
  // (só com as estruturas alinhadas) e o deixa selecionado.
  const locateInEnglish = (hunk: DiffHunk) => {
    const ta = enRef.current;
    if (!ta) return;
    const lines = ta.value.split('\n');
    const offsetOf = (line: number) =>
      lines.slice(0, Math.min(line, lines.length)).reduce((sum, l) => sum + l.length + 1, 0);
    const start = Math.min(offsetOf(hunk.oldStart), ta.value.length);
    const end = hunk.oldLines.length
      ? Math.min(offsetOf(hunk.oldStart + hunk.oldLines.length) - 1, ta.value.length)
      : start;
    // Altura do texto até o início do trecho, medida no próprio textarea
    // (respeita a quebra de linha visual); o valor volta igual em seguida.
    const full = ta.value;
    ta.value = full.slice(0, start);
    const top = ta.scrollHeight;
    ta.value = full;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(start, Math.max(start, end));
    ta.scrollTop = top > ta.clientHeight ? top - ta.clientHeight / 3 : 0;
  };

  const discard = async () => {
    const ok = await dialogs.confirm('O texto volta para a última versão salva.', {
      title: 'Descartar alterações?',
      confirmLabel: 'Descartar',
    });
    if (!ok) return;
    setPt(origPt);
    setEn(origEn);
    setStep('pt');
  };

  const save = async () => {
    const ok = await dialogs.confirm(
      'Os usuários passam a ver o novo texto assim que você salvar, nos dois idiomas.',
      { title: 'Publicar nova versão?', confirmLabel: 'Salvar e publicar', danger: false },
    );
    if (!ok) return;
    setSaving(true);
    try {
      await api.put(`/admin/legal/${kind}`, { content_pt: pt, content_en: en });
      onDirtyChange(false);
      await onSaved();
    } catch (e) {
      dialogs.alert(errorMessage(e), 'Erro ao salvar');
      setSaving(false);
    }
  };

  return (
    <div className="legal-editor">
      <div className="card-sub" style={{ marginBottom: 14 }}>
        {doc.updated_by
          ? `Versão em vigor publicada em ${fmtDate(doc.updated_at)} por @${doc.updated_by.username}.`
          : `Versão em vigor é o texto padrão do app, de ${fmtDate(doc.updated_at)}.`}
      </div>

      <div className="legal-steps">
        <span className={`legal-step${step === 'pt' ? ' active' : ' done'}`}>1. Português</span>
        <span className="legal-step-sep" />
        <span className={`legal-step${step === 'en' ? ' active' : ''}`}>2. Tradução e inglês</span>
      </div>

      {step === 'pt' ? (
        <div className="legal-narrow">
          <FormatHint />
          <textarea
            className="legal-textarea"
            value={pt}
            onChange={(e) => setPt(e.target.value)}
            spellCheck
            lang="pt-BR"
          />
          <div className="actions" style={{ marginTop: 14 }}>
            <button type="button" className="btn primary" disabled={!ptChanged} onClick={() => setStep('en')}>
              Concluir edição
            </button>
            <button type="button" className="btn ghost" onClick={() => setStep('en')}>
              {ptChanged ? 'Ir para o inglês' : 'Editar só o inglês'}
            </button>
            {(ptChanged || enChanged) && (
              <button type="button" className="btn ghost" onClick={discard}>
                Descartar alterações
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className={`legal-split${ptChanged ? '' : ' single'}`}>
            {ptChanged && (
              <section className="card legal-pane">
                <div className="legal-pane-head">
                  <div className="grow">
                    <div className="card-title">
                      Trechos alterados <Badge tone="green">{hunks.length}</Badge>
                    </div>
                    <div className="card-sub">
                      Cada trecho é o parágrafo inteiro em que houve mudança. Leve-os ao tradutor e substitua os
                      trechos correspondentes na versão em inglês ao lado.
                    </div>
                  </div>
                  {toTranslate.length > 0 && (
                    <CopyButton text={copyAll} label="Copiar todos" icon className="btn primary" />
                  )}
                </div>
                <div className="legal-pane-body">
                  {hunks.map((h, i) => (
                    <HunkView
                      key={i}
                      hunk={h}
                      index={i}
                      enLines={aligned ? oldEnLines : null}
                      onLocate={aligned ? () => locateInEnglish(h) : undefined}
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="card legal-pane">
              <div className="legal-pane-head">
                <div className="grow">
                  <div className="card-title">Versão em inglês</div>
                  {!ptChanged && (
                    <div className="card-sub">O português não mudou. Edite só o inglês, se quiser corrigir a tradução.</div>
                  )}
                </div>
              </div>
              <StructureWarning pt={normalizeText(pt)} en={normalizeText(en)} />
              <textarea
                ref={enRef}
                className="legal-textarea legal-pane-textarea"
                value={en}
                onChange={(e) => setEn(e.target.value)}
                spellCheck
                lang="en"
              />
            </section>
          </div>

          <div className="actions" style={{ marginTop: 14 }}>
            <button type="button" className="btn primary" disabled={!enChanged || saving} onClick={save}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
            <button type="button" className="btn ghost" disabled={saving} onClick={() => setStep('pt')}>
              Voltar para o português
            </button>
            {!enChanged && (
              <span className="field-hint">O botão Salvar libera depois que a versão em inglês for editada.</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function HunkView({
  hunk,
  index,
  enLines,
  onLocate,
}: {
  hunk: DiffHunk;
  index: number;
  enLines: string[] | null;
  onLocate?: () => void;
}) {
  const removed = hunk.newLines.length === 0;
  const inserted = hunk.oldLines.length === 0;

  // Trecho atual em inglês no mesmo lugar (só com as estruturas alinhadas).
  let enCurrent: string | null = null;
  let enAnchor: string | null = null;
  if (enLines) {
    if (!inserted) {
      enCurrent = enLines.slice(hunk.oldStart, hunk.oldStart + hunk.oldLines.length).join('\n');
    } else {
      for (let i = hunk.oldStart - 1; i >= 0; i--) {
        if (enLines[i].trim()) {
          enAnchor = enLines[i];
          break;
        }
      }
    }
  }

  return (
    <div className="legal-hunk">
      <div className="legal-hunk-head">
        <span className="legal-hunk-index">Trecho {index + 1}</span>
        {removed && <Badge tone="red">Removido</Badge>}
        {inserted && <Badge tone="green">Novo</Badge>}
        <span className="legal-hunk-actions">
          {onLocate && (
            <button type="button" className="btn ghost" onClick={onLocate}>
              Localizar em inglês
            </button>
          )}
          {!removed && <CopyButton text={hunk.newLines.join('\n')} label="Copiar" icon className="btn ghost" />}
        </span>
      </div>
      {removed ? (
        <pre className="legal-hunk-text removed">{hunk.oldLines.join('\n')}</pre>
      ) : (
        <pre className="legal-hunk-text">{hunk.newLines.join('\n')}</pre>
      )}
      {enCurrent && (
        <div className="legal-hunk-en">
          <div className="legal-hunk-label">{removed ? 'Apague em inglês' : 'Substitui em inglês'}</div>
          <pre className="legal-hunk-text muted">{enCurrent}</pre>
        </div>
      )}
      {enAnchor && (
        <div className="legal-hunk-en">
          <div className="legal-hunk-label">Entra em inglês logo depois de</div>
          <pre className="legal-hunk-text muted">{enAnchor}</pre>
        </div>
      )}
    </div>
  );
}

function FormatHint() {
  return (
    <div className="field-hint legal-hint">
      Cada parágrafo fica numa linha só, com uma linha em branco entre eles. Uma linha começando com{' '}
      <code>## </code> abre uma seção nova, e linhas começando com <code>- </code> formam uma lista. O que vem
      antes da primeira seção é a introdução.
    </div>
  );
}

/** Aviso quando as duas versões não têm o mesmo número de seções/itens. */
function StructureWarning({ pt, en }: { pt: string; en: string }) {
  const count = (text: string) => {
    const lines = splitLines(text);
    return {
      sections: lines.filter((l) => l.startsWith('## ')).length,
      items: lines.filter((l) => l.startsWith('- ')).length,
    };
  };
  const a = count(pt);
  const b = count(en);
  if (a.sections === b.sections && a.items === b.items) return null;
  return (
    <div className="legal-warning">
      As duas versões estão com estruturas diferentes. Português tem {a.sections} seções e {a.items} itens de
      lista, inglês tem {b.sections} seções e {b.items} itens.
    </div>
  );
}
