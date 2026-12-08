// Excel içe aktarma sihirbazı (ImportPage): saf durum makinesi ve önizleme biçimi (testli).
// Sunucu: GET /api/excel/template, POST /api/excel/import/preview (multipart), POST …/:batchId/commit | discard.
// Önizleme ve hata satırları yalnız bellekte (bileşen durumu); URL'ye, depoya, günlüğe yazılmaz.
import { hasKey, t, type TrKey } from '../i18n/tr.ts';

export interface Counts { add: number; update: number; unchanged: number }
export interface ImportSummary extends Counts {
  missingFromFile: string[];
  reactivated: string[];
  changes: { employeeNo: string; fields: string[] }[];
  structure: { hospitals: Counts; departments: Counts; units: Counts };
  errorCount: number;
}
export interface ImportErrorRow { sheet: string; row: number; column: string; code: string; message: string }
export interface ImportPreview { batchId: string; summary: ImportSummary; errors: ImportErrorRow[] }
/** Hata kodu (sunucu `error` kodu ya da istemci `import.err.*` anahtarı). */
export interface Problem { code: string }

export type ImportState =
  | { step: 'file'; problem?: Problem }
  | { step: 'uploading'; fileName: string }
  | { step: 'preview'; fileName: string; preview: ImportPreview; stale?: boolean; problem?: Problem }
  | { step: 'committing'; fileName: string; preview: ImportPreview }
  | { step: 'result'; fileName: string; applied: Counts };

export type ImportAction =
  | { type: 'upload'; fileName: string }
  | { type: 'previewed'; preview: ImportPreview }
  | { type: 'commit' }
  | { type: 'committed'; applied: Counts }
  | { type: 'failed'; code: string }
  | { type: 'reset' };

export const initialImport: ImportState = { step: 'file' };

/** Sihirbazın adım göstergesi: Şablon ve dosya aynı ekranda; yükleme dosya adımında sayılır. */
export type WizardStep = 'file' | 'preview' | 'result';
export function stepOf(s: ImportState): WizardStep {
  if (s.step === 'file' || s.step === 'uploading') return 'file';
  if (s.step === 'result') return 'result';
  return 'preview';
}

export function importReducer(s: ImportState, a: ImportAction): ImportState {
  switch (a.type) {
    case 'reset': return initialImport;
    case 'upload': return { step: 'uploading', fileName: a.fileName };
    case 'previewed': return s.step === 'uploading' ? { step: 'preview', fileName: s.fileName, preview: a.preview } : s;
    case 'commit': return s.step === 'preview' && canCommit(s) ? { step: 'committing', fileName: s.fileName, preview: s.preview } : s;
    case 'committed': return s.step === 'committing' ? { step: 'result', fileName: s.fileName, applied: a.applied } : s;
    case 'failed': {
      const problem = { code: a.code };
      if (s.step === 'committing') {
        // süresi dolan önizleme kapanmıştır: dosya yeniden yüklenir
        if (a.code === 'batchExpired' || a.code === 'batchClosed') return { step: 'file', problem };
        // canlı bu arada değişti: önizleme artık uygulanacak şey değil; içe al kapalı, yeniden önizlenir
        return { step: 'preview', fileName: s.fileName, preview: s.preview, stale: a.code === 'stale', problem };
      }
      return { step: 'file', problem };
    }
  }
}

/**
 * Sunucuda açık (içe alınmamış) önizleme: yalnız önizleme adımında. İçe alma sürerken null: çıkışta iptal (keepalive)
 * gönderilmez, yoksa sunucuda iptal içe almadan önce kilidi alıp içe almayı batchClosed ile düşürebilirdi.
 */
export function openBatchOf(s: ImportState): string | null {
  return s.step === 'preview' ? s.preview.batchId : null;
}

/** Gelen önizleme yanıtı sahiplenilir mi: yalnız yükleme sürüyorsa ve sayfa açıksa; değilse sunucuda iptal edilir. */
export function adoptsPreview(s: ImportState, mounted: boolean): boolean {
  return mounted && s.step === 'uploading';
}

/** Sayfa düzeyindeki (her adımda çizili) dosya girdisinin seçimi kabul edilir mi: yükleme ya da içe alma sürmüyorsa. */
export function acceptsFile(s: ImportState): boolean {
  return s.step !== 'uploading' && s.step !== 'committing';
}

/**
 * Seçilen dosyanın planı (fix round 2 Z5): açık önizleme dosya geçerli olsun olmasın önce iptal edilir (Başka dosya seç
 * ile seçilen geçersiz dosya eski önizlemeyi sunucuda açık bırakmaz); sorun varsa sihirbaz sonra hata ile dosya adımına döner.
 */
export function uploadPlan(s: ImportState, f: { name: string; size: number }): { discard: string | null; problem: TrKey | null } {
  return { discard: openBatchOf(s), problem: fileProblem(f) };
}

export function canCommit(s: ImportState): boolean {
  return s.step === 'preview' && s.preview.summary.errorCount === 0 && !s.stale;
}

/** Sunucu içe aktarma sınırı (server/src/security.ts IMPORT_BODY_LIMIT). */
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;

export function fileProblem(f: { name: string; size: number }): TrKey | null {
  if (!/\.xlsx$/i.test(f.name)) return 'import.err.type';
  if (f.size === 0) return 'import.err.empty';
  if (f.size > IMPORT_MAX_BYTES) return 'import.err.size';
  return null;
}

/** Sorunun Türkçe iletisi: istemci anahtarı, sunucu kodu (err.*) ya da genel ileti; ham kod gösterilmez. */
export function problemText(p: Problem): string {
  if (hasKey(p.code)) return t(p.code);
  const k = `err.${p.code}`;
  return hasKey(k) ? t(k) : t('err.generic');
}

export type CardKey = 'add' | 'update' | 'unchanged' | 'missing';
export function previewCards(s: ImportSummary): { key: CardKey; n: number }[] {
  return [
    { key: 'add', n: s.add },
    { key: 'update', n: s.update },
    { key: 'unchanged', n: s.unchanged },
    { key: 'missing', n: s.missingFromFile.length },
  ];
}

export type StructureKey = 'hospitals' | 'departments' | 'units';
export function structureCounts(st: ImportSummary['structure']): { key: StructureKey; add: number; update: number }[] {
  return (['hospitals', 'departments', 'units'] as const)
    .map((key) => ({ key, add: st[key].add, update: st[key].update }))
    .filter((x) => x.add + x.update > 0);
}

/** Hata satırının iletisi: sunucunun Türkçe iletisi (değer içermez), yoksa kodun sözlük karşılığı. */
export function errorText(e: ImportErrorRow): string {
  if (e.message.trim()) return e.message;
  const k = `importErr.${e.code}`;
  return hasKey(k) ? t(k) : t('err.generic');
}
