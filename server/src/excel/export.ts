// Güvenli Excel dışa aktarma: personel listesi ve maliyet dağıtım matrisi.
// Her metin hücresi `safeCell`'den geçer (formül enjeksiyonu); hiçbir hücreye formül yazılmaz. Para ₺ (kuruş / 100).
import { activeManualSplit, allocationTargets, type CostMap, type MultiAllocation, type OrgState } from '@os/domain';
import ExcelJS from 'exceljs';
import { PAY_TYPE_LABELS } from './parse.ts';

export const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MONEY_FMT = '#,##0.00 "₺"';
const PERCENT_FMT = '0.0%';

/** Hücre başındaki `= + - @ \t \r` formül olarak yorumlanmasın diye başına `'` eklenir. */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

const tl = (kurus: number) => kurus / 100;
const collator = new Intl.Collator('tr-TR', { sensitivity: 'base' });

/** Dışa aktarmanın kaynağı (dosyanın "Bilgi" bölümünde yazılır). */
export interface ExportContext {
  /** null: canlı yapı. */
  scenarioName: string | null;
  paramsYear: number;
  raisePct: number;
  /** YYYY-MM-DD (Europe/Istanbul). */
  date: string;
}

function headerRow(ws: ExcelJS.Worksheet, values: string[]): void {
  const r = ws.addRow(values.map(safeCell));
  r.font = { bold: true };
  r.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFEAE4' } }; });
}

function infoSheet(wb: ExcelJS.Workbook, ctx: ExportContext, extra: [string, string | number][] = []): void {
  const ws = wb.addWorksheet('Bilgi');
  ws.columns = [{ width: 28 }, { width: 48 }];
  const rows: [string, string | number][] = [
    ['Kaynak', ctx.scenarioName === null ? 'Canlı yapı' : `Senaryo: ${ctx.scenarioName}`],
    ['Bordro parametre yılı', ctx.paramsYear],
    ['Yıllık artış (%)', ctx.raisePct],
    ['Oluşturma tarihi', ctx.date],
    ...extra,
    ['Not', 'Yıllık maliyet 12 aylık koşu hızıdır. Bu dosya maaş verisi içerir (KVKK): yalnız yetkili kişilerle paylaşın.'],
  ];
  for (const [k, v] of rows) ws.addRow([safeCell(k), typeof v === 'string' ? safeCell(v) : v]);
  ws.getColumn(1).font = { bold: true };
}

/** Senaryoda "Maliyeti sıfırla" ile işaretlenen kişinin etiketi (arayüzdeki rozetle aynı). */
const EXIT_LABEL = 'Çıkış (senaryo)';

/** Aktif personel listesi: kişi, birim, hastane, ücret tipi, aylık ortalama ve yıllık maliyet. */
export async function staffWorkbook(s: OrgState, costs: CostMap, ctx: ExportContext): Promise<{ buf: Buffer; rows: number }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Organizasyon Şeması';
  const ws = wb.addWorksheet('Personel', { views: [{ state: 'frozen', ySplit: 1 }] });
  const cols = ['Sicil No', 'Ad', 'Soyad', 'Görev', 'Departman', 'Birim', 'Kadro Hastanesi', 'Efor Dağılımı', 'Ücret Tipi', 'Özel Durum',
    'Aylık ortalama (₺)', 'Yıllık maliyet (12 ay)', 'ARGE %'];
  // Senaryo çıktısı: maliyeti sıfırlanan (senaryoda çıkış) kişi 0 TL ile listelenir; açıklaması bu sütundadır. Canlıda sütun yok.
  const scenario = ctx.scenarioName !== null;
  if (scenario) cols.push('Senaryo durumu');
  headerRow(ws, cols);
  ws.columns = [12, 16, 16, 22, 24, 24, 22, 28, 16, 18, 18, 20, 10, ...(scenario ? [18] : [])].map((width) => ({ width }));

  const dept = new Map(s.departments.map((d, i) => [d.id, { name: d.name, i }]));
  const unit = new Map(s.units.map((u) => [u.id, u.name]));
  const hosp = new Map(s.hospitals.map((h) => [h.id, h]));
  const people = s.people
    .filter((p) => p.active && costs.has(p.id))
    .sort((a, b) =>
      (dept.get(a.departmentId)?.i ?? Infinity) - (dept.get(b.departmentId)?.i ?? Infinity)
      || collator.compare(a.unitId ? unit.get(a.unitId) ?? '' : '', b.unitId ? unit.get(b.unitId) ?? '' : '')
      || collator.compare(a.lastName, b.lastName) || collator.compare(a.firstName, b.firstName) || a.employeeNo.localeCompare(b.employeeNo));

  let annual = 0;
  for (const p of people) {
    const c = costs.get(p.id)!;
    annual += c.annual;
    // ARGE payı da yazılır (2026-12-10): "AH %30, KUH %30, ARGE %40"; ARGE 0 iken metin eskisi gibi
    const effort = [
      ...p.effort.map((e) => `${hosp.get(e.hospitalId)?.code ?? '?'} %${(e.bp / 100).toLocaleString('tr-TR')}`),
      ...(p.rdBp > 0 ? [`ARGE %${(p.rdBp / 100).toLocaleString('tr-TR')}`] : []),
    ].join(', ');
    const row = ws.addRow([
      safeCell(p.employeeNo), safeCell(p.firstName), safeCell(p.lastName), safeCell(p.title),
      safeCell(dept.get(p.departmentId)?.name ?? ''), safeCell(p.unitId ? unit.get(p.unitId) ?? '' : ''),
      safeCell(hosp.get(p.payrollHospitalId)?.name ?? ''), safeCell(effort), safeCell(PAY_TYPE_LABELS[p.payType]),
      safeCell(p.specialCase ?? ''), tl(c.monthlyAvg), tl(c.annual), p.rdBp / 10000,
      ...(scenario ? [p.costZeroed ? EXIT_LABEL : ''] : []),
    ]);
    row.getCell(11).numFmt = MONEY_FMT;
    row.getCell(12).numFmt = MONEY_FMT;
    row.getCell(13).numFmt = PERCENT_FMT;
  }
  const total = ws.addRow(['Toplam', '', '', '', '', '', '', '', '', '', tl(Math.round(annual / 12)), tl(annual)]);
  total.font = { bold: true };
  total.getCell(11).numFmt = MONEY_FMT;
  total.getCell(12).numFmt = MONEY_FMT;

  infoSheet(wb, ctx, [['Kişi sayısı', people.length], ...(scenario ? [['Çıkış (senaryo), kişi', people.filter((p) => p.costZeroed).length] as [string, number]] : [])]);
  return { buf: Buffer.from(await wb.xlsx.writeBuffer()), rows: people.length };
}

/** Dağıtım matrisi: satır departman/birim, sütun hedef hastane, son sütun toplam; altta kaynak özeti. */
export async function allocationWorkbook(
  s: OrgState, a: MultiAllocation, ctx: ExportContext, filter: { departmentName: string | null; unitName?: string | null },
): Promise<{ buf: Buffer; rows: number }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Organizasyon Şeması';
  const ws = wb.addWorksheet('Dağıtım');
  // Çoklu kaynak (2026-12-14): başlıkta bütün kaynaklar; sütunlar tek kaynakta kaynak dışındakiler, aksi hâlde hepsi
  const sources = a.sourceHospitalIds.map((id) => s.hospitals.find((h) => h.id === id)!);
  const targets = allocationTargets(s, a.sourceHospitalIds);
  const dept = new Map(s.departments.map((d) => [d.id, d.name]));
  const unit = new Map(s.units.map((u) => [u.id, u.name]));

  for (const [k, v] of [
    [sources.length === 1 ? 'Kaynak hastane' : 'Kaynak hastaneler', sources.map((h) => `${h.name} (${h.code})`).join(', ')], ['Departman', filter.departmentName ?? 'Tümü'], ['Birim', filter.unitName ?? 'Tümü'],
    // Elle dağıtım (2026-12-22): kaynaklardan birinde kural etkinse tutarlar elle girilen paylara göredir
    ...(sources.some((h) => activeManualSplit(s, h.id) !== null) ? [['Manuel dağıtım', 'Uygulandı'] as const] : []),
  ] as const) {
    const r = ws.addRow([safeCell(k), safeCell(v)]);
    r.getCell(1).font = { bold: true };
  }
  ws.addRow([]);

  headerRow(ws, ['Departman', 'Birim', ...targets.map((h) => h.name), 'Toplam']);
  const matrix = new Map<string, { departmentId: string; unitId: string | null; byTarget: Map<string, number> }>();
  for (const r of a.rows) {
    const key = `${r.departmentId}\u0000${r.unitId ?? ''}`;
    const m = matrix.get(key) ?? { departmentId: r.departmentId, unitId: r.unitId, byTarget: new Map<string, number>() };
    m.byTarget.set(r.targetHospitalId, (m.byTarget.get(r.targetHospitalId) ?? 0) + r.annual);
    matrix.set(key, m);
  }
  const money = (row: ExcelJS.Row, from: number) => { for (let i = from; i <= targets.length + 3; i++) row.getCell(i).numFmt = MONEY_FMT; };
  const colTotals = targets.map(() => 0);
  for (const m of matrix.values()) {
    const vals = targets.map((h) => m.byTarget.get(h.id) ?? 0);
    vals.forEach((v, i) => { colTotals[i]! += v; });
    const row = ws.addRow([
      safeCell(dept.get(m.departmentId) ?? ''), safeCell(m.unitId ? unit.get(m.unitId) ?? '' : '(birimsiz)'),
      ...vals.map(tl), tl(vals.reduce((x, y) => x + y, 0)),
    ]);
    money(row, 3);
  }
  const distributed = colTotals.reduce((x, y) => x + y, 0);
  const totalRow = ws.addRow(['Toplam', '', ...colTotals.map(tl), tl(distributed)]);
  totalRow.font = { bold: true };
  money(totalRow, 3);

  ws.addRow([]);
  for (const [k, v] of [
    ['Kaynak toplam', a.total], ['Dağıtılan', distributed], ['Kaynakta kalan', a.retained],
    ['Dağıtılamayan (efor girilmemiş)', a.undistributable],
  ] as const) {
    const r = ws.addRow([safeCell(k), '', tl(v)]);
    r.getCell(1).font = { bold: true };
    r.getCell(3).numFmt = MONEY_FMT;
  }
  ws.columns = [{ width: 32 }, { width: 28 }, ...targets.map(() => ({ width: 20 })), { width: 20 }];

  infoSheet(wb, ctx);
  return { buf: Buffer.from(await wb.xlsx.writeBuffer()), rows: matrix.size };
}

/** İçe aktarma hata raporu: ekrandaki tabloyla aynı sütunlar (sayfa, satır, sütun, sorun); tutar ya da ad yazılmaz. */
export async function errorReportWorkbook(errors: readonly { sheet: string; row: number; column: string; message: string }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Hatalar');
  headerRow(ws, ['Sayfa', 'Satır', 'Sütun', 'Sorun']);
  for (const e of errors) ws.addRow([safeCell(e.sheet), e.row, safeCell(e.column), safeCell(e.message)]);
  ws.columns = [{ width: 18 }, { width: 8 }, { width: 24 }, { width: 80 }];
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
