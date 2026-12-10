// computePreview: hastane öneki çözümü (veritabanısız). Dosya bellekte üretilir; veri sentetiktir.
import { describe, expect, it } from 'vitest';
import { buildBudgetBook, type BudgetRowSpec } from '../../../tests/helpers/budgetXlsx.ts';
import { parseBudgetWorkbook } from './parse.ts';
import { computePreview, emptyAnswers, type PreviewContext } from './preview.ts';

const HOSP = [
  { id: 'h-ah', code: 'AH', name: 'Ana Hastane' },
  { id: 'h-kuh', code: 'KUH', name: 'Kuzey Üniversite' },
  { id: 'h-izah', code: 'İZAH', name: 'İzmir Hastanesi' },
];

const row = (name: string): BudgetRowSpec => ({
  fields: { 'Maliyet Merkezi': 'MM1', 'Ana Kategori': 'Yazılım', 'Alt Kategori': 'Lisans', 'Bütçe Kalem Adı': name, Faturalayan: 'Acme' },
  currency: 'TL',
  price: 100,
  qty: 1,
});

async function run(prefixes: string[], ctx: Partial<PreviewContext> = {}, hospital: Record<string, string> = {}) {
  const buf = await buildBudgetBook({ kind: 'opex', sheets: prefixes.map((p) => ({ name: `${p} BT Bakım`, rows: [row(`${p} kalem`)] })) });
  const answers = emptyAnswers();
  Object.assign(answers.hospital, hospital);
  const full: PreviewContext = { hospitals: HOSP, map: [], existing: [], aliases: new Map(), currentVersionId: null, ...ctx };
  return computePreview({ parsed: await parseBudgetWorkbook(buf), filename: 'x.xlsx', answers }, full, 2027);
}

describe('computePreview: hastane öneki', () => {
  it('önerisi olan önek soru üretmez; resolved ve plan eşleme kaydında, önizlemede autoHospitals', async () => {
    const { preview, plan } = await run(['AH', 'KUH Eğitim', 'IAH']);
    expect(preview.questions.hospital).toEqual([]);
    expect(preview.answered).toBe(true);
    expect(preview.groups.added).toHaveLength(3); // satırlar hastanesi çözülmüş sayıldı
    expect(plan.hospitalAnswers).toEqual([
      { sheetPrefix: 'AH', hospitalId: 'h-ah', subLabel: null },
      { sheetPrefix: 'KUH Eğitim', hospitalId: 'h-kuh', subLabel: 'KUH Eğitim' },
      { sheetPrefix: 'IAH', hospitalId: 'h-izah', subLabel: null },
    ]);
    expect(plan.items.find((i) => i.row.prefix === 'KUH Eğitim')).toMatchObject({ hospitalId: 'h-kuh', subLabel: 'KUH Eğitim' });
    expect(preview.autoHospitals).toEqual([
      { prefix: 'AH', hospitalId: 'h-ah', subLabel: null },
      { prefix: 'KUH Eğitim', hospitalId: 'h-kuh', subLabel: 'KUH Eğitim' },
      { prefix: 'IAH', hospitalId: 'h-izah', subLabel: null },
    ]);
  });

  it('önerisi olmayan önek sorulur ve cevaplanana kadar plana girmez', async () => {
    const { preview, plan } = await run(['AH', 'Bilinmez']);
    expect(preview.questions.hospital).toEqual([{ prefix: 'Bilinmez', suggestion: null, answer: null }]);
    expect(preview.answered).toBe(false);
    expect(plan.hospitalAnswers.map((a) => a.sheetPrefix)).toEqual(['AH']);
    const given = await run(['AH', 'Bilinmez'], {}, { Bilinmez: 'h-ah' });
    expect(given.preview.questions.hospital).toEqual([{ prefix: 'Bilinmez', suggestion: null, answer: 'h-ah' }]);
    expect(given.plan.hospitalAnswers.map((a) => a.sheetPrefix)).toEqual(['AH', 'Bilinmez']);
  });

  it('eşlemede kayıtlı önek ne soru ne autoHospitals; kayıt olmayan öneri otomatik', async () => {
    const { preview, plan } = await run(['AH', 'KUH Hastane'], { map: [{ sheetPrefix: 'AH', hospitalId: 'h-izah', subLabel: null }] });
    expect(preview.questions.hospital).toEqual([]);
    expect(preview.autoHospitals).toEqual([{ prefix: 'KUH Hastane', hospitalId: 'h-kuh', subLabel: 'KUH Hastane' }]);
    expect(plan.hospitalAnswers.map((a) => a.sheetPrefix)).toEqual(['KUH Hastane']);
  });
});
