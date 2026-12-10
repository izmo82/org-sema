// Bütçe testlerinin Excel dosyaları: exceljs ile bellekte üretilir (diske yazılmaz, commit edilmez).
// Başlık adları ve sırası gerçek dosyalarla aynıdır; değerler tamamen sentetiktir.
import type { BudgetKind } from '@os/domain';
import ExcelJS from 'exceljs';

export type BudgetCell = ExcelJS.CellValue;

export const MONTH_NAMES = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
] as const;

export const CAPEX_HEADERS = ['Maliyet Merkezi', 'Talep Eden', 'Açıklama', 'Kategori', 'Öncelik', 'Para Birimi'] as const;

export const OPEX_HEADERS = [
  'Maliyet Merkezi', 'İş Birimi / Fonksiyon', 'Alt Kategori', 'Ana Kategori', 'Bütçe Kalem Adı', 'Kullanım Amacı / Kapsam',
  'BT Sahibi', 'Maliyet Türü', 'Faturalayan', 'Faturalayan Diğer ise Giriniz', 'Üretici / Tedarikçi / Hizmet Sağlayıcı',
  'Tedarikçi Diğer ise Giriniz', 'Lisans Sayısı', 'Sözleşme Başlangıç Tarihi', 'Sözleşme Bitiş Tarihi',
  'Grup Kontratı Var mı?', 'Ürün / Çözüm Adı', 'Benzer Çözüm Var mı?', 'Mevcut Alternatif Çözüm',
  'Ortak Kullanım/Alım Potansiyeli', 'Açıklama', 'Öncelik', 'Para Birimi',
] as const;

/** 1. satırdaki aylık blok etiketleri, blok sırasıyla. */
export const BLOCKS = ['Br. Fiyat', 'Adet', 'Tutar (Orijinal)', 'Tutar (TL)'] as const;

export interface BudgetRowSpec {
  /** Açıklayıcı sütunlar, başlık adıyla. Verilmeyen hücre boş kalır. */
  fields?: Record<string, BudgetCell>;
  /** Kısayol: `fields['Para Birimi']`. */
  currency?: BudgetCell;
  /** Sayı: 12 aya aynı değer. Dizi: ay ay (eksik/undefined boş hücre). */
  price?: number | BudgetCell[];
  qty?: number | BudgetCell[];
  /** "Tutar (Orijinal)" hücreleri (okunmaz). */
  orig?: BudgetCell[];
  /** "Tutar (TL)" hücreleri: sayı, `{ formula, result }`, sonuçsuz formül `{ formula }` ya da `{ error: '#N/A' }`. */
  tl?: BudgetCell[];
}

export interface BudgetBookSpec {
  kind: BudgetKind;
  /** Para birimi → 12 aylık kur. Verilmezse Parametreler'de kur bloğu olmaz. */
  fx?: Partial<Record<'USD' | 'EUR' | 'GPB', number[]>>;
  /** "Ocak" başlığının sütunu (1 tabanlı, en az 3); gerçek dosyalarda iki dosyada farklıdır. Varsayılan 6. */
  fxColumn?: number;
  sheets: { name: string; rows: BudgetRowSpec[] }[];
  /** Ek sayfalar (ör. "AH Özet"); içlerinde başlık benzeri sentetik metin olur, veri sayfası değildir. */
  extraSheets?: string[];
}

const expand = (v: number | BudgetCell[] | undefined): BudgetCell[] =>
  typeof v === 'number' ? Array.from({ length: 12 }, () => v) : Array.from({ length: 12 }, (_, i) => v?.[i] ?? null);

function yearEnd(cells: BudgetCell[]): BudgetCell {
  let sum = 0;
  for (const c of cells) {
    if (typeof c === 'number') sum += c;
    else if (c && typeof c === 'object' && 'result' in c && typeof c.result === 'number') sum += c.result;
  }
  return { formula: 'SUM(A1:L1)', result: sum };
}

export async function buildBudgetBook(spec: BudgetBookSpec): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();

  // Parametreler: ilk sütunlarda ilgisiz liste başlıkları, sağda "Ocak … Aralık"; "Ocak"ın solunda para birimi etiketleri.
  const par = wb.addWorksheet('Parametreler');
  const oc = spec.fxColumn ?? 6;
  const head: BudgetCell[] = Array.from({ length: oc - 1 + 12 }, () => null);
  head[0] = 'AH - Maliyet Merkezleri';
  head[1] = 'Para Birimleri';
  MONTH_NAMES.forEach((m, i) => { head[oc - 1 + i] = m; });
  par.addRow(head);
  const filler = ['Örnek A', 'TL', 'Örnek B', 'EUR ', 'Örnek C'];
  filler.forEach((v, i) => { par.getRow(i + 2).getCell(1).value = v; });
  par.getRow(2).getCell(oc - 1).value = 'Liste notu'; // kur etiketi olmayan, ilgisiz değer
  let r = 3;
  for (const cur of ['USD', 'EUR', 'GPB'] as const) {
    const rates = spec.fx?.[cur];
    if (!rates) continue;
    par.getRow(r).getCell(oc - 1).value = cur;
    rates.forEach((x, i) => { par.getRow(r).getCell(oc + i).value = x; });
    r++;
  }

  const desc: readonly string[] = spec.kind === 'opex' ? OPEX_HEADERS : CAPEX_HEADERS;
  for (const sh of spec.sheets) {
    const ws = wb.addWorksheet(sh.name);
    const g1: BudgetCell[] = desc.map(() => null);
    const g2: BudgetCell[] = [...desc];
    for (const label of BLOCKS) {
      for (let i = 0; i < 12; i++) { g1.push(label); g2.push(MONTH_NAMES[i]!); }
      g1.push(label); g2.push('Yıl Sonu');
    }
    ws.addRow(g1);
    ws.addRow(g2);
    for (const row of sh.rows) {
      const fields = { ...(row.fields ?? {}) };
      if (row.currency !== undefined) fields['Para Birimi'] = row.currency;
      const price = expand(row.price);
      const qty = expand(row.qty);
      const orig = expand(row.orig);
      const tl = expand(row.tl);
      ws.addRow([
        ...desc.map((h) => fields[h] ?? null),
        ...price, null,
        ...qty, null,
        ...orig, yearEnd(orig),
        ...tl, yearEnd(tl),
      ]);
    }
  }

  for (const name of spec.extraSheets ?? []) {
    const ws = wb.addWorksheet(name);
    ws.addRow([null, 'Özet']);
    ws.addRow(['Toplam', 'Örnek']);
    ws.addRow(['Örnek kalem', 1]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
