// Çıkışlar başlığındaki "PDF raporu indir" düğmesi (2026-12-22). İki rol; ekrandaki görünüm modelleriyle (view, pay)
// raporu tarayıcıda üretir. pdfmake ve yazı tipleri ilk tıklamada yüklenir. İlerleme düğme metninde ve canlı bölgede.
import { useCallback, useId, useReducer, useRef } from 'react';
import { api } from '../../api.ts';
import { Icon } from '../../components/Icon.tsx';
import { useToast } from '../../components/Toast.tsx';
import { saveBlob } from '../../download.ts';
import { t } from '../../i18n/tr.ts';
import { useMe } from '../../session.tsx';
import type { ExitPayView } from '../entitlements.ts';
import type { ExitView } from '../model.ts';
import { buildExitReport, reportFileName } from './model.ts';
import { loadPhotos, resizeToJpeg } from './photos.ts';
import { flowLabel, flowStep, isBusy, runReport, type FlowState } from './reportFlow.ts';
import { renderReportPdf } from './render.ts';

export function ExitReportButton({ view, pay, ready }: { view: ExitView; pay: ExitPayView | null; ready: boolean }) {
  const [state, dispatch] = useReducer(flowStep, { phase: 'idle' } as FlowState);
  const me = useMe();
  const toast = useToast();
  const noteId = useId();
  // tıklama anındaki görünüm (üretim sürerken ekran değişse de rapor tutarlı)
  const latest = useRef({ view, pay });
  latest.current = { view, pay };
  const busy = isBusy(state);

  const run = useCallback(() => {
    if (busy || !ready) return;
    const { view: v, pay: p } = latest.current;
    const now = new Date();
    const name = reportFileName(v, now);
    void runReport({
      build: () => buildExitReport({ view: v, pay: p, preparedBy: me.data?.user.displayName ?? '', now }),
      fileName: () => name,
      loadPhotos: (people, onProgress) => loadPhotos(people, { fetch: window.fetch.bind(window), resize: (b) => resizeToJpeg(b), onProgress }),
      render: renderReportPdf,
      save: (blob, file) => {
        saveBlob(blob, file);
        toast.show(t('exits.report.ready', { file }), 'success');
      },
      audit: async (rows) => { await api.send<void>('POST', '/api/audit/export', { kind: 'exitsPdf', rows }); },
      dispatch,
    });
  }, [busy, ready, me.data, toast]);

  const note = state.phase === 'error' ? t('exits.report.error') : state.phase === 'done' && state.auditFailed ? t('exits.report.auditError') : '';

  return (
    <span className="exits-report">
      <button
        type="button"
        className="button button--secondary button--sm"
        onClick={run}
        disabled={busy || !ready}
        aria-busy={busy || undefined}
        aria-describedby={note ? noteId : undefined}
      >
        <Icon name="download" size={16} />
        {flowLabel(state)}
      </button>
      <span id={noteId} className={`exits-report__note${state.phase === 'error' ? ' exits-report__note--error' : ''}`} role="status" aria-live="polite">
        {busy ? flowLabel(state) : note}
      </span>
    </span>
  );
}
