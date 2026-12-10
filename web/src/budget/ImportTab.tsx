// "Yükleme ve sürümler" sekmesi. Yönetici: OPEX ve CAPEX kartları → dosya seç → önizleme (özet, gruplar, sorular tek tek) →
// onayla ya da vazgeç → sonuç; altında sürümler. `user` yalnız sürümler bölümünü görür.
// Önizleme (tutar içerir) yalnız bileşen belleğindedir: URL'ye, localStorage/sessionStorage'a, günlüğe yazılmaz; dosya adı
// hata iletisine girmez. Açık önizleme varken sekmeden/sayfadan çıkılırsa sunucudaki önizleme iptal edilir (keepalive,
// ImportPage kalıbı); başka ekrana geçişte önce sorulur. Sunucu tek doğruluk kaynağıdır: her cevap sunucuya gider, önizleme
// yanıtla yenilenir. Önizleme bayatlarsa (409 stale) bütçeye özel metinle "Yeniden yükle" sunulur.
import type { BudgetKind, Id } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError, describeError } from '../api.ts';
import { Skeleton } from '../components/Data.tsx';
import { Dialog } from '../components/Dialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { useLeaveGuard } from '../components/Shell.tsx';
import { useToast } from '../components/Toast.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { budgetKeys, type BudgetResponse } from './data.ts';
import { PreviewGroups, PreviewSummary } from './ImportPreviewView.tsx';
import {
  canCommit, nextQuestion, openQuestions, questionList, type BudgetPreview, type CommitResponse, type PreviewResponse, type QuestionRef,
} from './importModel.ts';
import { Q_HEADING_ID, Q_STATUS_ID, QuestionFlow } from './QuestionCard.tsx';
import { VersionsView } from './VersionsView.tsx';

type Hospital = { id: Id; name: string };
type AnswerBody = Parameters<React.ComponentProps<typeof QuestionFlow>['onAnswer']>[0];

const KINDS: readonly BudgetKind[] = ['opex', 'capex'];
const discardPath = (batchId: string) => `/api/budget/import/${encodeURIComponent(batchId)}/discard`;

/** Sihirbaz adımları; önizleme ve sonuç yalnız bellekte. */
type Wizard =
  | { step: 'idle'; error: string | null }
  | { step: 'uploading'; kind: BudgetKind }
  | { step: 'preview'; kind: BudgetKind; batchId: string; preview: BudgetPreview; stale: boolean; error: string | null; busy: boolean; pairs: Record<string, Id> }
  | { step: 'committing'; kind: BudgetKind; batchId: string; preview: BudgetPreview; pairs: Record<string, Id> }
  | { step: 'done'; kind: BudgetKind; result: CommitResponse };

export function ImportTab({ year, items, hospitals, versions }: {
  year: number;
  items: BudgetResponse['items'];
  hospitals: readonly Hospital[];
  versions: BudgetResponse['versions'];
}) {
  const { isAdmin } = useSession();
  return (
    <div className="budget-import">
      {isAdmin && <Uploader year={year} items={items} hospitals={hospitals} versions={versions} />}
      <VersionsView year={year} hospitals={hospitals} />
    </div>
  );
}

function Uploader({ year, items, hospitals, versions }: {
  year: number; items: BudgetResponse['items']; hospitals: readonly Hospital[]; versions: BudgetResponse['versions'];
}) {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [w, setW] = useState<Wizard>({ step: 'idle', error: null });
  const [cursor, setCursor] = useState<QuestionRef | null>(null);
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  /** Yeniden yükleme (stale) için seçilen dosya; yalnız bellekte. */
  const file = useRef<{ kind: BudgetKind; file: File } | null>(null);
  const state = useRef<Wizard>(w);
  useLayoutEffect(() => { state.current = w; }, [w]);
  /** Durumu hem çizime hem olay işleyicilerinin okuduğu ref'e hemen yazar (çift tıklamada ikinci istek çıkmaz). */
  const put = useCallback((next: Wizard) => { state.current = next; setW(next); }, []);
  /** Sunucuda açık önizlemenin kimliği; kapanışta bundan iptal gönderilir. İptali gönderilen bir daha gönderilmez. */
  const open = useRef<string | null>(null);
  const mounted = useRef(true);

  const closeKeepalive = useCallback(() => {
    // içe alma sürerken iptal gönderilmez (commit sunucuda sürüyor)
    if (state.current.step === 'committing') return;
    const id = open.current;
    if (id) { open.current = null; api.sendKeepalive(discardPath(id)); }
  }, []);

  useEffect(() => {
    mounted.current = true;
    window.addEventListener('pagehide', closeKeepalive);
    return () => {
      mounted.current = false;
      window.removeEventListener('pagehide', closeKeepalive);
      closeKeepalive(); // sekme ya da ekran değişti
    };
  }, [closeKeepalive]);

  const discard = useCallback(async () => {
    const id = open.current;
    if (!id) return;
    open.current = null;
    try { await api.send('POST', discardPath(id)); } catch { /* zaten kapanmış ya da süresi dolmuş */ }
  }, []);

  // başka ekrana geçiş: önizleme açıkken sorulur
  useLeaveGuard(w.step === 'preview', (go) => setLeave({ go }));

  /** Sunucu hatası: kapanan/süresi dolan önizleme başa döner; bayat önizleme yeniden yükleme sunar; kalanı yerinde gösterilir. */
  const onError = (e: unknown): void => {
    const code = e instanceof ApiError ? e.code : 'generic';
    const cur = state.current;
    if (code === 'batchClosed' || code === 'batchExpired') {
      open.current = null;
      file.current = null;
      setCursor(null);
      put({ step: 'idle', error: describeError(e) });
      return;
    }
    if (cur.step === 'preview') put({ ...cur, busy: false, stale: cur.stale || code === 'stale', error: code === 'stale' ? null : describeError(e) });
  };

  const upload = useCallback(async (kind: BudgetKind, f: File) => {
    await discard(); // önceki önizleme (yeniden yükleme, başka dosya) sessizce iptal edilir
    file.current = { kind, file: f };
    setCursor(null);
    put({ step: 'uploading', kind });
    const fd = new FormData();
    fd.append('file', f, f.name);
    try {
      // yüklü kalemler güncel sürümden okunsun (düşen karar önceki karardan türetilir); hata önizlemeyi engellemez
      const [r] = await Promise.all([
        api.send<PreviewResponse>('POST', `/api/budget/import/preview?year=${year}&kind=${kind}`, fd),
        qc.refetchQueries({ queryKey: budgetKeys.year(year), exact: true }).catch(() => undefined),
      ]);
      if (!mounted.current) { api.sendKeepalive(discardPath(r.batchId)); return; }
      open.current = r.batchId;
      put({ step: 'preview', kind, batchId: r.batchId, preview: r.preview, stale: false, error: null, busy: false, pairs: {} });
      requestAnimationFrame(() => head.current?.focus());
    } catch (e) {
      file.current = null;
      if (mounted.current) put({ step: 'idle', error: describeError(e) });
    }
  }, [discard, qc, year]);

  /**
   * Cevap (ya da hata) sonrası odak: sorular sürüyorsa sıradaki kartın başlığı, bittiyse durum satırı. Odak, kart yeniden
   * çizildikten sonra (efekt) verilir; çizimden önce verilirse eski kartla birlikte sökülür. Disabled olan denetim odağı bırakır.
   */
  const wantFocus = useRef<string | null>(null);
  const refocus = (p: BudgetPreview | null) => { wantFocus.current = p && openQuestions(p) === 0 ? Q_STATUS_ID : Q_HEADING_ID; };
  useEffect(() => {
    const id = wantFocus.current;
    if (!id) return;
    wantFocus.current = null;
    (document.getElementById(id) ?? document.getElementById(Q_STATUS_ID))?.focus();
  });

  const answer = async (body: AnswerBody) => {
    const cur = state.current;
    if (cur.step !== 'preview' || cur.busy) return;
    put({ ...cur, busy: true, error: null });
    try {
      const p = await api.send<BudgetPreview>('POST', `/api/budget/import/${encodeURIComponent(cur.batchId)}/answers`, body);
      if (!mounted.current) return;
      // elle eşlemeler (yalnız bu oturumda): geri alma düğmesi için izlenir
      const pairs = { ...cur.pairs };
      if ('pairs' in body) for (const [ref, id] of Object.entries(body.pairs)) { if (id === null) delete pairs[ref]; else pairs[ref] = id; }
      if (openQuestions(p) > 0) setCursor(null); // cevaptan sonra sıradaki cevapsız soruya geçilir; hepsi bitince bakılan soruda kalınır
      put({ ...cur, preview: p, pairs, busy: false, error: null });
      refocus(p);
    } catch (e) {
      if (mounted.current) { onError(e); refocus(cur.preview); }
    }
  };

  const commit = async () => {
    const cur = state.current;
    if (cur.step !== 'preview' || !canCommit(cur.preview, cur.busy)) return;
    put({ step: 'committing', kind: cur.kind, batchId: cur.batchId, preview: cur.preview, pairs: cur.pairs });
    try {
      const r = await api.send<CommitResponse>('POST', `/api/budget/import/${encodeURIComponent(cur.batchId)}/commit`);
      open.current = null;
      file.current = null;
      // ['budget', yıl] altındaki her sorgu (kalemler, sürüm listesi, fark, yıl seçici) yeniden çekilir
      await qc.invalidateQueries({ queryKey: budgetKeys.year(year) });
      if (!mounted.current) return;
      setCursor(null);
      put({ step: 'done', kind: cur.kind, result: r });
      requestAnimationFrame(() => head.current?.focus());
    } catch (e) {
      if (!mounted.current) return;
      put({ step: 'preview', kind: cur.kind, batchId: cur.batchId, preview: cur.preview, stale: false, error: null, busy: false, pairs: cur.pairs });
      onError(e);
    }
  };

  const cancel = async () => {
    await discard();
    file.current = null;
    setCursor(null);
    put({ step: 'idle', error: null });
    toast.show(t('budget.import.discarded'), 'success');
  };

  const reload = () => { const f = file.current; if (f) void upload(f.kind, f.file); };

  const p = w.step === 'preview' || w.step === 'committing' ? w.preview : null;
  const busy = w.step === 'preview' && w.busy;
  const list = p ? questionList(p) : [];
  // seçili soru önizlemede hâlâ varsa o; yoksa sıradaki cevapsız soru
  const current = p
    ? (cursor && list.some((q) => q.kind === cursor.kind && q.ref === cursor.ref) ? cursor : nextQuestion(p))
    : null;
  const open_n = p ? openQuestions(p) : 0;
  const stale = w.step === 'preview' && w.stale;
  const committable = w.step === 'preview' && !w.stale && canCommit(w.preview, w.busy);

  return (
    <section className="budget-panel-section" aria-labelledby={`${uid}-t`}>
      <h2 id={`${uid}-t`} className="budget-panel-section__title" ref={head} tabIndex={-1}>{t('budget.import.title')}</h2>
      <p className="field-hint">{t('budget.import.lead')}</p>

      {(w.step === 'idle' || w.step === 'uploading' || w.step === 'done') && (
        <>
          <div className="budget-upload-cards" role="group" aria-label={t('budget.import.cards')}>
            {KINDS.map((k) => (
              <UploadCard
                key={k}
                kind={k}
                current={versions[k]?.label ?? null}
                busy={w.step === 'uploading'}
                onFile={(f) => { void upload(k, f); }}
              />
            ))}
          </div>
          {w.step === 'uploading' && (
            <div role="status" aria-busy="true"><Skeleton rows={1} /><p className="field-hint">{t('budget.import.uploading')}</p></div>
          )}
          {w.step === 'idle' && w.error && (
            <div className="notice notice--danger" role="alert">
              <Icon name="alert" className="notice__icon" />
              <div><p className="notice__title">{t('budget.import.uploadFailed')}</p><p>{w.error}</p></div>
            </div>
          )}
        </>
      )}

      {w.step === 'done' && <DoneSummary kind={w.kind} result={w.result} />}

      {p && (w.step === 'preview' || w.step === 'committing') && (
        <div className="budget-preview">
          <PreviewSummary preview={p} hospitals={hospitals} busy={busy || w.step === 'committing' || stale} onAnswer={(b) => { void answer(b); }} />
          <PreviewGroups preview={p} items={items} hospitals={hospitals} pairs={w.pairs} busy={busy || w.step === 'committing' || stale} onAnswer={(b) => { void answer(b); }} />
          <QuestionFlow
            preview={p}
            current={current}
            onGo={setCursor}
            hospitals={hospitals}
            busy={busy || w.step === 'committing' || stale}
            onAnswer={(b) => { void answer(b); }}
          />
          {busy && <p className="field-hint" role="status">{t('budget.import.busy')}</p>}

          {stale && (
            <div className="notice notice--warning" role="alert">
              <Icon name="alert" className="notice__icon" />
              <p>{t('budget.import.stale')}</p>
            </div>
          )}
          {w.step === 'preview' && w.error && (
            <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{w.error}</p></div>
          )}

          <div className="budget-form__actions">
            <button type="button" className="button button--ghost" onClick={() => { void cancel(); }} disabled={w.step === 'committing'}>{t('budget.import.discard')}</button>
            {stale && file.current && (
              <button type="button" className="button button--primary" onClick={reload}><Icon name="refresh" size={16} />{t('budget.import.reload')}</button>
            )}
            <button
              type="button"
              className={stale ? 'button button--secondary' : 'button button--primary'}
              disabled={!committable}
              aria-busy={w.step === 'committing' || undefined}
              aria-describedby={!committable && w.step === 'preview' && open_n > 0 ? `${uid}-why` : undefined}
              onClick={() => { void commit(); }}
            >
              <Icon name="check" size={16} />{w.step === 'committing' ? t('budget.import.committing') : t('budget.import.commit')}
            </button>
          </div>
          {w.step === 'preview' && open_n > 0 && <p id={`${uid}-why`} className="field-hint">{t('budget.import.commitBlocked', { n: fmt.count(open_n) })}</p>}
        </div>
      )}

      <Dialog
        open={leave !== null}
        onClose={() => setLeave(null)}
        title={t('budget.import.leaveTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setLeave(null)}>{t('budget.import.leaveStay')}</button>
            <button type="button" className="button button--primary" onClick={() => { const go = leave?.go; setLeave(null); closeKeepalive(); go?.(); }}>
              {t('budget.import.leaveGo')}
            </button>
          </>
        )}
      >
        <p>{t('budget.import.leaveBody')}</p>
      </Dialog>
    </section>
  );
}

/** Tür kartı: görünür etiketli yerel dosya girişi (.xlsx); önizleme sürerken ya da yüklenirken kapalı. */
function UploadCard({ kind, current, busy, onFile }: { kind: BudgetKind; current: string | null; busy: boolean; onFile: (f: File) => void }) {
  const uid = useId();
  return (
    <div className="budget-card budget-upload-card">
      <h3 className="budget-card__title">
        <span className={`budget-swatch budget-swatch--${kind}`} aria-hidden="true" />
        {t(`budget.import.card.${kind}`)}
      </h3>
      <p className="budget-card__caption">{current ? t('budget.import.cardCurrent', { label: current }) : t('budget.import.cardNone')}</p>
      <div className="field">
        <label htmlFor={uid}>{t('budget.import.fileLabel', { kind: t(`budget.tab.${kind}`) })}</label>
        <input
          id={uid}
          type="file"
          className="input"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={busy}
          aria-busy={busy || undefined}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = ''; // aynı dosya yeniden seçilebilsin
            if (f) onFile(f);
          }}
        />
      </div>
    </div>
  );
}

/** Onay sonrası özet: yalnız sayılar (tutar yok). */
function DoneSummary({ kind, result }: { kind: BudgetKind; result: CommitResponse }) {
  const c = result.counts;
  const rows: { key: 'items' | 'added' | 'changed' | 'unchanged' | 'removed' | 'excluded'; n: number }[] = [
    { key: 'items', n: c.items }, { key: 'added', n: c.added }, { key: 'changed', n: c.changed },
    { key: 'unchanged', n: c.unchanged }, { key: 'removed', n: c.removed }, { key: 'excluded', n: c.excluded },
  ];
  return (
    <div className="notice budget-done" role="status">
      <Icon name="check" className="notice__icon" />
      <div>
        <p className="notice__title">{t('budget.import.doneTitle')}</p>
        <p>{t('budget.import.doneBody', { kind: t(`budget.tab.${kind}`) })}</p>
        <dl className="budget-facts">
          {rows.map((r) => <div key={r.key} className="budget-fact"><dt>{t(`budget.import.count.${r.key}`)}</dt><dd className="num">{fmt.count(r.n)}</dd></div>)}
        </dl>
      </div>
    </div>
  );
}
