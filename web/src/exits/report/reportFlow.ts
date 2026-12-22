// "PDF indir" akışı (2026-12-22): saf durum makinesi + bağımlılıkları dışarıdan alan yürütücü. Sıra: rapor modeli →
// fotoğraflar (ilerlemeli) → PDF → indirme → denetim kaydı. Üretim hatasında indirme ve denetim olmaz; denetim hatası
// indirilmiş PDF'i geri almaz, yalnız uyarı bırakır. Hata ayrıntısı hiçbir yere yazılmaz (tutar içerebilir).
import { fmt } from '../../format.ts';
import { t } from '../../i18n/tr.ts';
import type { ExitReport } from './model.ts';

export type FlowState =
  | { phase: 'idle' }
  | { phase: 'photos'; done: number; total: number }
  | { phase: 'pdf' }
  | { phase: 'done'; auditFailed: boolean }
  | { phase: 'error' };

export type FlowEvent =
  | { type: 'start' }
  | { type: 'photos'; done: number; total: number }
  | { type: 'pdf' }
  | { type: 'done'; auditFailed: boolean }
  | { type: 'fail' };

export const isBusy = (s: FlowState) => s.phase === 'photos' || s.phase === 'pdf';

/**
 * Düğme ne zaman etkin (inceleme düzeltmesi 2026-12-22): haklar ve bordro parametreleri hâlâ yüklenirken üretilen rapor
 * "yüklenemedi" der ve tasarrufu "—" gösterirdi. Haklar hesaplandıysa ya da uçları gerçekten hata verdiyse hazır.
 */
export function reportReady(o: { pay: boolean; payFailed: boolean; payrollPending: boolean }): boolean {
  return !o.payrollPending && (o.pay || o.payFailed);
}

export function flowStep(s: FlowState, e: FlowEvent): FlowState {
  if (e.type === 'start') return isBusy(s) ? s : { phase: 'photos', done: 0, total: 0 };
  if (!isBusy(s)) return s; // geç gelen ilerleme ya da sonuç: üretim sürmüyor
  switch (e.type) {
    case 'photos': return { phase: 'photos', done: e.done, total: e.total };
    case 'pdf': return { phase: 'pdf' };
    case 'done': return { phase: 'done', auditFailed: e.auditFailed };
    case 'fail': return { phase: 'error' };
  }
}

export function flowLabel(s: FlowState): string {
  if (s.phase === 'photos' && s.total > 0) return t('exits.report.photos', { done: fmt.count(s.done), total: fmt.count(s.total) });
  if (isBusy(s)) return t('exits.report.building');
  return t('exits.report.button');
}

type PhotoPerson = { id: string; hasPhoto: boolean };

export interface RunDeps {
  build: () => Pick<ExitReport, 'rowCount' | 'groups'> & Partial<ExitReport>;
  fileName: () => string;
  loadPhotos: (people: PhotoPerson[], onProgress: (done: number, total: number) => void) => Promise<Map<string, string>>;
  render: (report: ExitReport, photos: ReadonlyMap<string, string>) => Promise<Blob>;
  save: (blob: Blob, name: string) => void;
  audit: (rows: number) => Promise<void>;
  dispatch: (e: FlowEvent) => void;
}

export async function runReport(d: RunDeps): Promise<void> {
  d.dispatch({ type: 'start' });
  let rows: number;
  try {
    const report = d.build() as ExitReport;
    rows = report.rowCount;
    const people = report.groups.flatMap((g) => g.people.map((p) => ({ id: p.id, hasPhoto: p.hasPhoto })));
    const photos = await d.loadPhotos(people, (done, total) => d.dispatch({ type: 'photos', done, total }));
    d.dispatch({ type: 'pdf' });
    const blob = await d.render(report, photos);
    d.save(blob, d.fileName());
  } catch {
    d.dispatch({ type: 'fail' });
    return;
  }
  let auditFailed = false;
  try {
    await d.audit(rows);
  } catch {
    auditFailed = true;
  }
  d.dispatch({ type: 'done', auditFailed });
}
