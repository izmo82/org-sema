// Testlerin içe aktarma dosyaları: exceljs ile bellekte üretilir (diske yazılmaz, commit edilmez).
// Başlıklar şablondan bağımsız olarak burada sabitlenir: şablon/ayrıştırıcı sözleşmesini test eder.
import ExcelJS from 'exceljs';

export type Cell = ExcelJS.CellValue;
export type Rows = Cell[][];

export const HEADERS = {
  Hastaneler: ['Kod', 'Ad', 'Dağıtıcı (Evet/Hayır)', 'Sıra'],
  Departmanlar: ['Ad', 'Açıklama', 'Sorumlu Sicil No'],
  Birimler: ['Departman', 'Ad', 'Açıklama', 'Sorumlu Sicil No'],
  Personel: [
    'Sicil No', 'Ad', 'Soyad', 'Görev', 'Departman', 'Birim', 'Yönetici Sicil No', 'Kadro Hastanesi Kodu',
    'İşe Başlama (GG.AA.YYYY)', 'Ücret Tipi', 'Tutar (₺, aylık)', 'SGK Teşviki (Evet/Hayır)', 'Özel Durum',
  ],
  Efor: ['Sicil No', 'Hastane Kodu', 'Yüzde'],
} as const;

export type SheetName = keyof typeof HEADERS;

export interface BookSpec {
  Hastaneler?: Rows;
  Departmanlar?: Rows;
  Birimler?: Rows;
  Personel?: Rows;
  Efor?: Rows;
  /** Hücre biçimi (ör. yüzde): `{ 'Efor!C2': '0%' }`. */
  numFmt?: Record<string, string>;
  /** Bu sayfalar dosyaya hiç eklenmez. */
  omit?: SheetName[];
  /** Personel sayfasına 14. sütun başlığı eklenir (isteğe bağlı ARGE % sütunu); satırlar `personRow({ arge })` ile gelir. */
  personelExtraHeader?: string;
}

/** Başlık satırı + verilen satırlar; `undefined` hücre boş kalır. */
export async function buildBook(spec: BookSpec): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const name of Object.keys(HEADERS) as SheetName[]) {
    if (spec.omit?.includes(name)) continue;
    const ws = wb.addWorksheet(name);
    ws.addRow([...HEADERS[name], ...(name === 'Personel' && spec.personelExtraHeader !== undefined ? [spec.personelExtraHeader] : [])]);
    for (const r of spec[name] ?? []) ws.addRow(r);
  }
  for (const [ref, fmt] of Object.entries(spec.numFmt ?? {})) {
    const [sheet, addr] = ref.split('!') as [string, string];
    wb.getWorksheet(sheet)!.getCell(addr).numFmt = fmt;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function readBook(buf: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

/** Sayfanın tüm satırları (başlık dahil), hücre değerleri olarak. */
export function sheetRows(wb: ExcelJS.Workbook, name: string): Cell[][] {
  const ws = wb.getWorksheet(name);
  if (!ws) throw new Error(`sayfa yok: ${name}`);
  const out: Cell[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    const vals: Cell[] = [];
    for (let c = 1; c <= ws.columnCount; c++) vals.push(row.getCell(c).value);
    out.push(vals);
  });
  return out;
}

/** Tipik geçerli bir kişi satırı (Personel sütun sırasıyla). */
export function personRow(o: {
  no: string; first?: Cell; last?: Cell; title?: string; dept: string; unit?: string | null; manager?: string | null;
  hospital: string; start?: Cell; payType?: string; amount?: Cell; sgk?: Cell; special?: string | null; arge?: Cell;
}): Cell[] {
  const row: Cell[] = [
    o.no, o.first ?? 'Ad', o.last ?? 'Soyad', o.title ?? 'Uzman', o.dept, o.unit ?? null, o.manager ?? null, o.hospital,
    o.start ?? '01.03.2019', o.payType ?? 'Net', o.amount ?? '30.000,00', o.sgk ?? 'Hayır', o.special ?? null,
  ];
  if (o.arge !== undefined) row.push(o.arge);
  return row;
}
