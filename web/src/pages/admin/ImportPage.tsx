// /yonetim/ice-aktar (yalnız yönetici): Excel içe aktarma sihirbazı. Şablonu indir → dosyayı bırak ya da seç (klavyeyle
// de) → önizleme (eklenecek / güncellenecek / değişmeyecek / dosyada yok + yapı sayıları + hata tablosu; hata varken
// "İçe al" kapalı) → içe al → sonuç. Durum makinesi admin/importModel.ts'te (testli).
// Önizleme yalnız bileşen belleğinde: URL'ye, localStorage/IndexedDB'ye, günlüğe yazılmaz. Önizleme açıkken çıkılırsa
// (Vazgeç, başka dosya, başka ekran, sekme kapanması) sunucudaki önizleme iptal edilir (discard); başka ekrana geçişte
// önce onay sorulur. Süresi dolan önizleme (batchExpired) dosya adımına döner; canlı bu arada değiştiyse (stale) "İçe al"
// kapanır ve aynı dosya yeniden önizlenir.
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useReducer, useRef, useState, type DragEvent, type RefObject } from 'react';
import { Link } from 'react-router';
import { api, ApiError, describeError } from '../../api.ts';
import {
  canCommit, errorText, fileProblem, importReducer, initialImport, previewCards, problemText, stepOf, structureCounts,
  type Counts, type ImportErrorRow, type ImportPreview, type WizardStep,
} from '../../admin/importModel.ts';
import { TableWrap } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { useLeaveGuard } from '../../components/Shell.tsx';
import { useToast } from '../../components/Toast.tsx';
import { saveBlob } from '../../download.ts';
import { fmt } from '../../format.ts';
import { t, type TrKey } from '../../i18n/tr.ts';
import { keys } from '../../scenario/data.ts';

const STEPS: readonly WizardStep[] = ['file', 'preview', 'result'];
/** Ayrıntı listelerinde en çok bu kadar sicil (tam sayı başlıkta). */
const LIST_MAX = 50;

const discardPath = (batchId: string) => `/api/excel/import/${encodeURIComponent(batchId)}/discard`;

export function ImportPage() {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [s, dispatch] = useReducer(importReducer, initialImport);
  const [over, setOver] = useState(false);
  const [templating, setTemplating] = useState(false);
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const dropBtn = useRef<HTMLButtonElement>(null);
  const resultHead = useRef<HTMLHeadingElement>(null);
  const previewHead = useRef<HTMLHeadingElement>(null);
  /** Yeniden önizleme (stale) için seçilen dosya; yalnız bellekte. */
  const fileRef = useRef<File | null>(null);
  /** Sunucuda açık (içe alınmamış) önizleme; çıkışta iptal edilir. */
  const openBatch = useRef<string | null>(null);

  const preview: ImportPreview | null = s.step === 'preview' || s.step === 'committing' ? s.preview : null;
  useEffect(() => { openBatch.current = preview && s.step !== 'result' ? preview.batchId : null; });

  // sayfa kapanırken ya da ekrandan çıkılırken açık önizleme iptal edilir (yanıt beklenmez)
  useEffect(() => {
    const onHide = () => { if (openBatch.current) api.sendKeepalive(discardPath(openBatch.current)); };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      onHide();
    };
  }, []);

  const discard = useCallback(async () => {
    const id = openBatch.current;
    openBatch.current = null;
    if (!id) return;
    try { await api.send('POST', discardPath(id)); } catch { /* zaten kapanmış ya da süresi dolmuş: sorun değil */ }
  }, []);

  // başka ekrana geçiş: önizleme açıkken sorulur (içe alınırken geçilmez)
  useLeaveGuard(s.step === 'preview', (go) => setLeave({ go }));

  const upload = useCallback(async (file: File) => {
    const problem = fileProblem(file);
    if (problem) {
      dispatch({ type: 'reset' });
      dispatch({ type: 'failed', code: problem });
      return;
    }
    await discard();
    fileRef.current = file;
    dispatch({ type: 'upload', fileName: file.name });
    const fd = new FormData();
    fd.append('file', file, file.name);
    try {
      const p = await api.send<ImportPreview>('POST', '/api/excel/import/preview', fd);
      openBatch.current = p.batchId;
      dispatch({ type: 'previewed', preview: p });
      requestAnimationFrame(() => previewHead.current?.focus());
    } catch (e) {
      dispatch({ type: 'failed', code: e instanceof ApiError ? e.code : 'generic' });
    }
  }, [discard]);

  const commit = async () => {
    if (!canCommit(s) || s.step !== 'preview') return;
    const batchId = s.preview.batchId;
    dispatch({ type: 'commit' });
    try {
      const r = await api.send<{ applied: Counts }>('POST', `/api/excel/import/${encodeURIComponent(batchId)}/commit`);
      openBatch.current = null;
      fileRef.current = null;
      // tüm ekranlar (şema, liste, hastaneler, dağıtım) canlıyı yeniden çeker
      await qc.invalidateQueries({ queryKey: keys.org });
      dispatch({ type: 'committed', applied: r.applied });
      requestAnimationFrame(() => resultHead.current?.focus());
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'generic';
      if (code === 'batchExpired' || code === 'batchClosed') openBatch.current = null;
      dispatch({ type: 'failed', code });
    }
  };

  const reset = async () => {
    await discard();
    fileRef.current = null;
    dispatch({ type: 'reset' });
    toast.show(t('import.discarded'), 'success');
    requestAnimationFrame(() => dropBtn.current?.focus());
  };
  const refresh = () => { if (fileRef.current) void upload(fileRef.current); };

  const downloadTemplate = async () => {
    setTemplating(true);
    try {
      const { blob, filename } = await api.download('/api/excel/template');
      const name = filename ?? 'personel-sablonu.xlsx';
      saveBlob(blob, name);
      toast.show(t('import.templateDone', { file: name }), 'success');
    } catch (e) {
      toast.show(describeError(e), 'error');
    } finally {
      setTemplating(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file && s.step !== 'uploading') void upload(file);
  };

  const step = stepOf(s);
  const busyUpload = s.step === 'uploading';
  return (
    <div className="page page--admin page--import">
      <header className="page-head admin-head">
        <h1 className="page-title">{t('page.iceAktar')}</h1>
      </header>
      <p className="page-lead admin-lead">{t('import.lead')}</p>

      <ol className="wizard-steps" aria-label={t('import.steps')}>
        {STEPS.map((k, i) => {
          const idx = STEPS.indexOf(step);
          const state = i < idx ? 'done' : i === idx ? 'current' : 'todo';
          return (
            <li key={k} className={`wizard-step is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="wizard-step__n" aria-hidden="true">{state === 'done' ? <Icon name="check" size={14} /> : i + 1}</span>
              <span className="wizard-step__label">{t(`import.step.${k}` as TrKey)}</span>
            </li>
          );
        })}
      </ol>

      {step === 'file' && (
        <section className="import-panel" aria-labelledby={`${uid}-file`}>
          <h2 id={`${uid}-file`} className="sr-only">{t('import.step.file')}</h2>
          <div className="import-template">
            <button type="button" className="button button--secondary" onClick={() => { void downloadTemplate(); }} disabled={templating} aria-describedby={`${uid}-tpl`}>
              <Icon name="download" size={16} />{t('import.template')}
            </button>
            <p id={`${uid}-tpl`} className="field-hint">{t('import.templateHint')}</p>
          </div>

          <div
            className={over ? 'dropzone is-over' : busyUpload ? 'dropzone is-busy' : 'dropzone'}
            onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
            onDrop={onDrop}
            onClick={(e) => { if (e.target === e.currentTarget && !busyUpload) input.current?.click(); }}
            aria-busy={busyUpload || undefined}
          >
            <Icon name="file" size={32} className="dropzone__icon" />
            {busyUpload ? (
              <p className="dropzone__title" role="status">{t('import.uploading', { file: s.fileName })}</p>
            ) : (
              <>
                <p className="dropzone__title">{t('import.drop')}</p>
                <button
                  ref={dropBtn}
                  type="button"
                  className="button button--primary"
                  onClick={() => input.current?.click()}
                  aria-describedby={`${uid}-drop-hint${s.step === 'file' && s.problem ? ` ${uid}-problem` : ''}`}
                >
                  <Icon name="upload" size={16} />{t('import.choose')}
                </button>
              </>
            )}
            <p id={`${uid}-drop-hint`} className="field-hint">{t('import.dropHint')}</p>
            <input
              ref={input}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void upload(file);
              }}
            />
          </div>
          {s.step === 'file' && s.problem && (
            <div className="notice notice--danger" role="alert" id={`${uid}-problem`}>
              <Icon name="alert" className="notice__icon" /><p>{problemText(s.problem)}</p>
            </div>
          )}
          <p className="import-privacy"><Icon name="info" size={16} /><span>{t('import.privacy')}</span></p>
        </section>
      )}

      {preview && (s.step === 'preview' || s.step === 'committing') && (
        <PreviewPanel
          uid={uid}
          headRef={previewHead}
          fileName={s.fileName}
          preview={preview}
          committing={s.step === 'committing'}
          stale={s.step === 'preview' && Boolean(s.stale)}
          problem={s.step === 'preview' ? s.problem ?? null : null}
          committable={canCommit(s)}
          onCommit={() => { void commit(); }}
          onCancel={() => { void reset(); }}
          onAnother={() => { void reset().then(() => input.current?.click()); }}
          onRefresh={refresh}
        />
      )}

      {s.step === 'result' && (
        <section className="import-panel import-result" aria-labelledby={`${uid}-result`}>
          <p className="import-result__icon" aria-hidden="true"><Icon name="check" size={28} /></p>
          <h2 id={`${uid}-result`} ref={resultHead} tabIndex={-1} className="import-result__title">{t('import.resultTitle')}</h2>
          <p className="import-result__body" role="status">
            {t('import.resultBody', { add: fmt.count(s.applied.add), update: fmt.count(s.applied.update), unchanged: fmt.count(s.applied.unchanged) })}
          </p>
          <div className="import-actions">
            <Link className="button button--secondary" to="/sema">{t('import.resultChart')}</Link>
            <Link className="button button--secondary" to="/liste">{t('import.resultList')}</Link>
            <button type="button" className="button button--primary" onClick={() => { dispatch({ type: 'reset' }); requestAnimationFrame(() => dropBtn.current?.focus()); }}>
              {t('import.again')}
            </button>
          </div>
        </section>
      )}

      <Dialog
        open={leave !== null}
        onClose={() => setLeave(null)}
        size="sm"
        title={t('import.leaveTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setLeave(null)}>{t('import.leaveStay')}</button>
            <button
              type="button"
              className="button button--primary"
              onClick={() => {
                const go = leave?.go;
                setLeave(null);
                void discard().then(() => go?.());
              }}
            >
              {t('import.leaveConfirm')}
            </button>
          </>
        )}
      >
        <p>{t('import.leaveBody')}</p>
      </Dialog>
    </div>
  );
}

function PreviewPanel({ uid, headRef, fileName, preview, committing, stale, problem, committable, onCommit, onCancel, onAnother, onRefresh }: {
  uid: string;
  headRef: RefObject<HTMLHeadingElement | null>;
  fileName: string;
  preview: ImportPreview;
  committing: boolean;
  stale: boolean;
  problem: { code: string } | null;
  committable: boolean;
  onCommit: () => void;
  onCancel: () => void;
  onAnother: () => void;
  onRefresh: () => void;
}) {
  const sum = preview.summary;
  const errors = preview.errors;
  const structure = structureCounts(sum.structure);
  const hasErrors = sum.errorCount > 0;
  const reasonId = `${uid}-commit-reason`;
  return (
    <section className="import-panel" aria-labelledby={`${uid}-preview`}>
      <h2 id={`${uid}-preview`} ref={headRef} tabIndex={-1} className="import-file">
        <Icon name="file" size={18} /><span>{t('import.previewOf', { file: fileName })}</span>
      </h2>

      <ul className="import-cards">
        {previewCards(sum).map((c) => (
          <li key={c.key} className={`import-card import-card--${c.key}`}>
            <span className="import-card__n num">{fmt.count(c.n)}</span>
            <span className="import-card__label">{t(`import.card.${c.key}` as TrKey)}</span>
            <span className="import-card__hint">{t(`import.card.${c.key}Hint` as TrKey)}</span>
          </li>
        ))}
      </ul>
      {sum.reactivated.length > 0 && <p className="import-line"><Icon name="info" size={16} /><span>{t('import.reactivated', { n: fmt.count(sum.reactivated.length) })}</span></p>}
      {structure.length > 0 && (
        <div className="import-structure">
          <h3 className="import-subtitle">{t('import.structure')}</h3>
          <ul>
            {structure.map((x) => (
              <li key={x.key}>{t('import.structureLine', { kind: t(`import.structure.${x.key}` as TrKey), add: fmt.count(x.add), update: fmt.count(x.update) })}</li>
            ))}
          </ul>
        </div>
      )}
      {sum.changes.length > 0 && (
        <details className="import-details">
          <summary>{t('import.changes', { n: fmt.count(sum.changes.length) })}</summary>
          <ul className="import-codes">
            {sum.changes.slice(0, LIST_MAX).map((c) => <li key={c.employeeNo}><span className="num">{c.employeeNo}</span>{c.fields.length > 0 && <span className="muted"> · {c.fields.join(', ')}</span>}</li>)}
          </ul>
          {sum.changes.length > LIST_MAX && <p className="field-hint">{t('import.listMore', { n: fmt.count(sum.changes.length - LIST_MAX) })}</p>}
        </details>
      )}
      {sum.missingFromFile.length > 0 && (
        <details className="import-details">
          <summary>{t('import.missing', { n: fmt.count(sum.missingFromFile.length) })}</summary>
          <ul className="import-codes">
            {sum.missingFromFile.slice(0, LIST_MAX).map((no) => <li key={no} className="num">{no}</li>)}
          </ul>
          {sum.missingFromFile.length > LIST_MAX && <p className="field-hint">{t('import.listMore', { n: fmt.count(sum.missingFromFile.length - LIST_MAX) })}</p>}
        </details>
      )}

      {hasErrors && (
        <div className="import-errors">
          <div className="notice notice--danger" role="alert">
            <Icon name="alert" className="notice__icon" />
            <div>
              <p className="notice__title">{t('import.errorsTitle', { n: fmt.count(sum.errorCount) })}</p>
              <p>{t('import.errorsBody')}</p>
            </div>
          </div>
          {errors.length < sum.errorCount && <p className="field-hint">{t('import.errorsShown', { shown: fmt.count(errors.length), n: fmt.count(sum.errorCount) })}</p>}
          <TableWrap label={t('import.errorsTable')}>
            <ImportErrorTable errors={errors} />
          </TableWrap>
        </div>
      )}

      {problem && (
        <div className={stale ? 'notice notice--warning' : 'notice notice--danger'} role="alert">
          <Icon name="alert" className="notice__icon" /><p>{problemText(problem)}</p>
        </div>
      )}

      <div className="import-actions">
        <button type="button" className="button button--ghost" onClick={onCancel} disabled={committing}>{t('import.cancel')}</button>
        <button type="button" className="button button--secondary" onClick={onAnother} disabled={committing}>
          <Icon name="upload" size={16} />{t('import.another')}
        </button>
        {stale && (
          <button type="button" className="button button--secondary" onClick={onRefresh}>{t('import.refresh')}</button>
        )}
        <button
          type="button"
          className="button button--primary"
          onClick={onCommit}
          disabled={!committable}
          aria-busy={committing || undefined}
          aria-describedby={!committable && !committing ? reasonId : undefined}
        >
          <Icon name="import" size={16} />{committing ? t('import.committing') : t('import.commit')}
        </button>
      </div>
      {!committable && !committing && (
        <p id={reasonId} className="field-hint import-actions__reason">{hasErrors ? t('import.commitBlocked') : stale ? t('err.stale') : ''}</p>
      )}
    </section>
  );
}

/**
 * Önizleme hata tablosu (sayfa, satır, sütun, sorun). Telefonda yığılmış satır olur (sayfa · Satır n · sütun, altında
 * sorun); display değişse de tablo anlamı açık ARIA rolleriyle korunur (kullanıcı/denetim tabloları gibi).
 */
export function ImportErrorTable({ errors }: { errors: readonly ImportErrorRow[] }) {
  return (
    <table className="table import-error-table" role="table" aria-label={t('import.errorsTable')}>
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader">{t('import.col.sheet')}</th>
          <th scope="col" role="columnheader" className="num">{t('import.col.row')}</th>
          <th scope="col" role="columnheader">{t('import.col.column')}</th>
          <th scope="col" role="columnheader">{t('import.col.message')}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {errors.map((e, i) => (
          <tr key={`${e.sheet}-${e.row}-${e.column}-${i}`} role="row">
            <td role="cell" className="import-error-table__sheet">{e.sheet}</td>
            <td role="cell" className="num import-error-table__row"><span className="import-error-table__label">{t('import.col.row')} </span>{e.row}</td>
            <td role="cell" className="import-error-table__col">{e.column || t('fmt.empty')}</td>
            <td role="cell" className="import-error-table__msg">{errorText(e)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
