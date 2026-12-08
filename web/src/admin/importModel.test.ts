import { describe, expect, it } from 'vitest';
import {
  canCommit, errorText, fileProblem, IMPORT_MAX_BYTES, importReducer, initialImport, previewCards, stepOf, structureCounts,
  type ImportPreview, type ImportState,
} from './importModel.ts';

const summary = (over: Partial<ImportPreview['summary']> = {}): ImportPreview['summary'] => ({
  add: 3, update: 2, unchanged: 190, missingFromFile: ['S-1', 'S-2'], reactivated: ['S-9'], changes: [{ employeeNo: 'S-5', fields: ['Görev'] }],
  structure: { hospitals: { add: 1, update: 0, unchanged: 4 }, departments: { add: 0, update: 1, unchanged: 7 }, units: { add: 2, update: 0, unchanged: 21 } },
  errorCount: 0,
  ...over,
});
const preview = (over: Partial<ImportPreview> = {}): ImportPreview => ({ batchId: 'b1', summary: summary(), errors: [], ...over });

describe('fileProblem: istemci tarafı dosya denetimi (sunucu da denetler)', () => {
  it('yalnız .xlsx, en çok 5 MB, boş değil', () => {
    expect(IMPORT_MAX_BYTES).toBe(5 * 1024 * 1024);
    expect(fileProblem({ name: 'personel.xlsx', size: 1000 })).toBeNull();
    expect(fileProblem({ name: 'PERSONEL.XLSX', size: 1000 })).toBeNull();
    expect(fileProblem({ name: 'personel.xls', size: 1000 })).toBe('import.err.type');
    expect(fileProblem({ name: 'personel.csv', size: 1000 })).toBe('import.err.type');
    expect(fileProblem({ name: 'a.xlsx', size: IMPORT_MAX_BYTES + 1 })).toBe('import.err.size');
    expect(fileProblem({ name: 'a.xlsx', size: 0 })).toBe('import.err.empty');
  });
});

describe('importReducer: sihirbaz durumları', () => {
  it('dosya → yükleniyor → önizleme → içe alınıyor → sonuç', () => {
    let s: ImportState = initialImport;
    expect(stepOf(s)).toBe('file');
    s = importReducer(s, { type: 'upload', fileName: 'a.xlsx' });
    expect(s).toEqual({ step: 'uploading', fileName: 'a.xlsx' });
    s = importReducer(s, { type: 'previewed', preview: preview() });
    expect(stepOf(s)).toBe('preview');
    expect(canCommit(s)).toBe(true);
    s = importReducer(s, { type: 'commit' });
    expect(s.step).toBe('committing');
    expect(canCommit(s)).toBe(false);
    s = importReducer(s, { type: 'committed', applied: { add: 3, update: 2, unchanged: 190 } });
    expect(stepOf(s)).toBe('result');
    expect(importReducer(s, { type: 'reset' })).toEqual(initialImport);
  });
  it('hatalı dosyada içe al kapalı; yükleme hatası dosya adımına döner ve nedeni taşır', () => {
    const s = importReducer({ step: 'uploading', fileName: 'a.xlsx' }, { type: 'previewed', preview: preview({ summary: summary({ errorCount: 2 }), errors: [{ sheet: 'Personel', row: 4, column: 'Tutar (₺, aylık)', code: 'format', message: '' }] }) });
    expect(canCommit(s)).toBe(false);
    const f = importReducer({ step: 'uploading', fileName: 'a.xlsx' }, { type: 'failed', code: 'invalidFile' });
    expect(f).toEqual({ step: 'file', problem: { code: 'invalidFile' } });
  });
  it('süresi dolan önizleme (batchExpired) dosya adımına döner; canlı değiştiyse (stale) önizleme kalır, içe al kapanır', () => {
    const p: ImportState = { step: 'committing', fileName: 'a.xlsx', preview: preview() };
    expect(importReducer(p, { type: 'failed', code: 'batchExpired' })).toEqual({ step: 'file', problem: { code: 'batchExpired' } });
    const st = importReducer(p, { type: 'failed', code: 'stale' });
    expect(st).toMatchObject({ step: 'preview', stale: true, problem: { code: 'stale' } });
    expect(canCommit(st)).toBe(false);
    // başka bir onay hatası: önizleme kalır, yeniden denenebilir
    const other = importReducer(p, { type: 'failed', code: 'network' });
    expect(other).toMatchObject({ step: 'preview', problem: { code: 'network' } });
    expect(canCommit(other)).toBe(true);
  });
});

describe('önizleme kartları ve hata satırları', () => {
  it('eklenecek / güncellenecek / değişmeyecek / dosyada yok', () => {
    expect(previewCards(summary())).toEqual([
      { key: 'add', n: 3 }, { key: 'update', n: 2 }, { key: 'unchanged', n: 190 }, { key: 'missing', n: 2 },
    ]);
  });
  it('yapı sayıları (hastane, departman, birim): yalnız değişen türler', () => {
    expect(structureCounts(summary().structure)).toEqual([
      { key: 'hospitals', add: 1, update: 0 }, { key: 'departments', add: 0, update: 1 }, { key: 'units', add: 2, update: 0 },
    ]);
    expect(structureCounts({ hospitals: { add: 0, update: 0, unchanged: 1 }, departments: { add: 0, update: 0, unchanged: 1 }, units: { add: 0, update: 0, unchanged: 1 } })).toEqual([]);
  });
  it('hata iletisi: sunucunun Türkçe iletisi, yoksa kodun sözlük karşılığı', () => {
    expect(errorText({ sheet: 'Personel', row: 3, column: 'Ad', code: 'required', message: '"Ad" boş olamaz' })).toBe('"Ad" boş olamaz');
    expect(errorText({ sheet: 'Personel', row: 3, column: 'Ad', code: 'required', message: '' })).toBe('Zorunlu alan boş.');
  });
});

describe('açık önizlemenin sahipliği (fix round 1 Z3): yalnız sihirbaz durumundan türetilir', async () => {
  const { openBatchOf, adoptsPreview } = await import('./importModel.ts');
  it('yalnız önizleme adımında açık önizleme var; içe alınırken iptal edilecek önizleme yok', () => {
    expect(openBatchOf(initialImport)).toBeNull();
    expect(openBatchOf({ step: 'uploading', fileName: 'a.xlsx' })).toBeNull();
    expect(openBatchOf({ step: 'preview', fileName: 'a.xlsx', preview: preview() })).toBe('b1');
    expect(openBatchOf({ step: 'preview', fileName: 'a.xlsx', preview: preview(), stale: true, problem: { code: 'stale' } })).toBe('b1');
    // içe alma sürerken çıkışta iptal (keepalive) gönderilmez: aksi hâlde içe alma batchClosed ile düşebilir
    expect(openBatchOf({ step: 'committing', fileName: 'a.xlsx', preview: preview() })).toBeNull();
    expect(openBatchOf({ step: 'result', fileName: 'a.xlsx', applied: { add: 1, update: 0, unchanged: 0 } })).toBeNull();
  });
  it('önizleme yanıtı yalnız yükleme sürüyorsa sahiplenilir; sonra gelen (sıfırlanmış ya da ayrılmış) yanıt iptal edilir', () => {
    expect(adoptsPreview({ step: 'uploading', fileName: 'a.xlsx' }, true)).toBe(true);
    expect(adoptsPreview({ step: 'uploading', fileName: 'a.xlsx' }, false)).toBe(false);
    expect(adoptsPreview(initialImport, true)).toBe(false);
    expect(adoptsPreview({ step: 'preview', fileName: 'a.xlsx', preview: preview() }, true)).toBe(false);
    // reducer da yükleme dışında gelen önizlemeyi yok sayar
    expect(importReducer(initialImport, { type: 'previewed', preview: preview() })).toBe(initialImport);
  });
});

describe('sayfa düzeyindeki dosya girdisi (fix round 1 C1): her adımda çizili, seçim yalnız iş sürmüyorken kabul', async () => {
  const { acceptsFile } = await import('./importModel.ts');
  it('dosya, önizleme (Başka dosya seç) ve sonuç adımında seçilen dosya yüklenir; yükleme ve içe alma sürerken yok sayılır', () => {
    expect(acceptsFile(initialImport)).toBe(true);
    expect(acceptsFile({ step: 'file', problem: { code: 'batchExpired' } })).toBe(true);
    expect(acceptsFile({ step: 'preview', fileName: 'a.xlsx', preview: preview() })).toBe(true);
    expect(acceptsFile({ step: 'preview', fileName: 'a.xlsx', preview: preview(), stale: true, problem: { code: 'stale' } })).toBe(true);
    expect(acceptsFile({ step: 'result', fileName: 'a.xlsx', applied: { add: 1, update: 0, unchanged: 0 } })).toBe(true);
    expect(acceptsFile({ step: 'uploading', fileName: 'a.xlsx' })).toBe(false);
    expect(acceptsFile({ step: 'committing', fileName: 'a.xlsx', preview: preview() })).toBe(false);
  });
});

describe('seçilen dosyanın planı (fix round 2 Z5): açık önizleme geçersiz dosyada da önce iptal edilir', async () => {
  const { openBatchOf, uploadPlan } = await import('./importModel.ts');
  const open: ImportState = { step: 'preview', fileName: 'a.xlsx', preview: preview() };
  it('önizleme açıkken geçersiz dosya (Başka dosya seç): eski önizleme iptal edilir, sonra dosya hatası', () => {
    expect(uploadPlan(open, { name: 'resim.png', size: 10 })).toEqual({ discard: 'b1', problem: 'import.err.type' });
    expect(uploadPlan(open, { name: 'b.xlsx', size: IMPORT_MAX_BYTES + 1 })).toEqual({ discard: 'b1', problem: 'import.err.size' });
    // sıfırlama + hata sonrası önizleme artık sahiplenilmez: iptal sıfırlamadan önce yapılmalı, yoksa sunucuda açık kalır
    const after = importReducer(importReducer(open, { type: 'reset' }), { type: 'failed', code: 'import.err.type' });
    expect(openBatchOf(after)).toBeNull();
  });
  it('önizleme açıkken geçerli dosya: eski önizleme iptal edilir, yükleme sürer', () => {
    expect(uploadPlan(open, { name: 'b.xlsx', size: 10 })).toEqual({ discard: 'b1', problem: null });
  });
  it('açık önizleme yokken iptal edilecek bir şey yok', () => {
    expect(uploadPlan(initialImport, { name: 'resim.png', size: 10 })).toEqual({ discard: null, problem: 'import.err.type' });
    expect(uploadPlan({ step: 'result', fileName: 'a.xlsx', applied: { add: 1, update: 0, unchanged: 0 } }, { name: 'b.xlsx', size: 10 })).toEqual({ discard: null, problem: null });
  });
});
