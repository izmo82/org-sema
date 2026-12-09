// Excel içe aktarma: .xlsx → ImportedOrg (yalnız hücre değerleri; formül hesaplanmaz, makro/dış bağlantı okunmaz).
// Bu katman dosya içi kuralları denetler (zorunlu, biçim, dosya içi yineleme). Canlıya karşı başvuru, efor toplamı ve
// döngü denetimi `validate.ts`'tedir. Hata iletileri hücredeki tutarı içermez.
import type { PayType } from '@os/cost';
import { MAX_PAY_KURUS } from '@os/domain';
import ExcelJS from 'exceljs';
import { AppError } from '../errors.ts';
import { assertSafeXlsx } from './zip.ts';

export type ImportErrorCode = 'required' | 'format' | 'unknownRef' | 'duplicate' | 'effortSum' | 'cycle';
export interface ImportError { sheet: string; row: number; column: string; code: ImportErrorCode; message: string }

export interface ImportedHospital { row: number; code: string; name: string; isDistributor: boolean | null; sortOrder: number | null }
export interface ImportedDepartment { row: number; name: string; description: string | null; headEmployeeNo: string | null }
export interface ImportedUnit { row: number; departmentName: string; name: string; description: string | null; headEmployeeNo: string | null }
export interface ImportedPerson {
  row: number;
  employeeNo: string;
  firstName: string;
  lastName: string;
  title: string;
  departmentName: string;
  unitName: string | null;
  managerEmployeeNo: string | null;
  payrollHospitalCode: string;
  /** null: hücre boş (yeni kişide bilinmiyor, var olan kişide korunur). */
  startDate: string | null;
  payType: PayType;
  /** Kuruş. */
  payAmount: number;
  /** null: hücre boş (mevcut kişide korunur, yeni kişide Hayır). */
  sgkIncentive: boolean | null;
  specialCase: string | null;
  /** ARGE süresi payı (baz puan, 0..10000). null: sütun yok ya da hücre boş (var olan kişide korunur, yeni kişide 0). */
  rdBp: number | null;
}
export interface ImportedEffort { row: number; employeeNo: string; hospitalCode: string; bp: number }
export interface ImportedOrg {
  hospitals: ImportedHospital[];
  departments: ImportedDepartment[];
  units: ImportedUnit[];
  people: ImportedPerson[];
  efforts: ImportedEffort[];
}

// ---- Sayfa ve sütun sözleşmesi (şablon da buradan üretilir) ----

export const SHEET = {
  hospitals: 'Hastaneler',
  departments: 'Departmanlar',
  units: 'Birimler',
  people: 'Personel',
  effort: 'Efor',
} as const;

export const COLS = {
  hospitals: ['Kod', 'Ad', 'Dağıtıcı (Evet/Hayır)', 'Sıra'],
  departments: ['Ad', 'Açıklama', 'Sorumlu Sicil No'],
  units: ['Departman', 'Ad', 'Açıklama', 'Sorumlu Sicil No'],
  people: [
    'Sicil No', 'Ad', 'Soyad', 'Görev', 'Departman', 'Birim', 'Yönetici Sicil No', 'Kadro Hastanesi Kodu',
    'İşe Başlama (GG.AA.YYYY)', 'Ücret Tipi', 'Tutar (₺, aylık)', 'SGK Teşviki (Evet/Hayır)', 'Özel Durum',
  ],
  effort: ['Sicil No', 'Hastane Kodu', 'Yüzde'],
} as const;

/** İsteğe bağlı sondaki sütunlar (`COLS`'tan sonra gelir): başlık hücresi boşsa sütun yok sayılır, doluysa adı eşleşmeli. */
export const OPTIONAL_COLS = {
  people: ['ARGE %'],
} as const;

export const SHEET_ORDER: readonly string[] = Object.values(SHEET);

/** Ücret tipi etiketleri (kullanıcı onayı, spec §6). */
export const PAY_TYPE_LABELS: Record<PayType, string> = {
  net: 'Net',
  sgdp: 'Emekli SGDP',
  gross: 'Brüt',
  direct: 'Doğrudan Maliyet',
};

/** Bir sayfadaki veri satırı sınırı (hedef ölçek ~500 kişi). */
export const MAX_ROWS = 5000;

// ---- Hücre değerleri ----

export type Scalar = string | number | boolean | Date | null;

/** Karşılaştırma anahtarı: kırpılmış, iç boşluklar tek, Türkçe küçük harf (İ→i, I→ı). */
export const normKey = (s: string): string => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');

/**
 * Hücre değeri → tekil değer. Formülde yalnız önbellekteki sonuç kullanılır; sonuç yoksa ya da hata değeriyse
 * `undefined` (biçim hatası). Zengin metin/köprü metni düz metne çevrilir.
 */
export function cellScalar(v: ExcelJS.CellValue): Scalar | undefined {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v instanceof Date) return v;
  if (typeof v !== 'object') return undefined;
  if ('formula' in v || 'sharedFormula' in v) {
    const r = (v as { result?: unknown }).result;
    if (r === undefined || r === null || (typeof r === 'object' && !(r instanceof Date))) return undefined;
    return r as Scalar;
  }
  if ('richText' in v) return v.richText.map((t) => t.text).join('');
  if ('hyperlink' in v) {
    const t = (v as { text?: unknown }).text;
    if (typeof t === 'string') return t;
    if (t && typeof t === 'object' && 'richText' in t) return (t as ExcelJS.CellRichTextValue).richText.map((x) => x.text).join('');
    return null;
  }
  return undefined; // { error: '#N/A' } vb.
}

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Metin hücresi: kırpılır, denetim karakterleri atılır; tam sayı → metin (sicil). Tarih/mantıksal → null (biçim hatası). */
export function toText(v: Scalar): string | null {
  if (v === null) return '';
  if (typeof v === 'string') return v.replace(CONTROL, '').trim();
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : null;
  return null;
}

/**
 * Tutar (₺) → kuruş. Sayı hücresi en çok 2 ondalık. Metin Türkçe biçim: "12.500,00", "12500", "12.500", "12500,5";
 * ₺/TL ve boşluklar yok sayılır. Belirsiz ("12,500.00", "12.50") ya da negatif → null.
 */
export function toKurus(v: Scalar): number | null {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null;
    const k = Math.round(v * 100);
    if (Math.abs(v * 100 - k) > 1e-6 || !Number.isSafeInteger(k) || k > MAX_PAY_KURUS) return null;
    return k;
  }
  if (typeof v !== 'string') return null;
  const s = v.replace(/₺|TL/gi, '').replace(/[\s  ]/g, '');
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const lira = Number(m[1]!.replace(/\./g, ''));
  const k = lira * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  // Canlı ve senaryoyla aynı tavan (F-A2): üstü biçim hatası.
  return Number.isSafeInteger(k) && k <= MAX_PAY_KURUS ? k : null;
}

const isoOf = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2200 || t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Tarih: gerçek tarih hücresi (UTC gün), "GG.AA.YYYY" ya da "YYYY-AA-GG". Takvimde olmayan gün → null. */
export function toIsoDate(v: Scalar): string | null {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return isoOf(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  }
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (m) return isoOf(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return isoOf(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

const TRUE_WORDS = new Set(['evet', 'e', 'true', '1']);
const FALSE_WORDS = new Set(['hayır', 'hayir', 'h', 'false', '0']);

/** Evet/Hayır (E/H, true/false, 1/0; büyük/küçük harf ve boşluk duyarsız). Tanınmayan → null. */
export function toBool(v: Scalar): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : null;
  if (typeof v !== 'string') return null;
  const k = normKey(v);
  if (TRUE_WORDS.has(k)) return true;
  if (FALSE_WORDS.has(k)) return false;
  return null;
}

const PAY_BY_KEY = new Map<string, PayType>(
  (Object.entries(PAY_TYPE_LABELS) as [PayType, string][]).map(([k, label]) => [normKey(label).replace(/\s/g, ''), k]),
);

/** Ücret tipi etiketi → kod; büyük/küçük harf ve boşluk duyarsız. */
export function toPayType(v: Scalar): PayType | null {
  if (typeof v !== 'string') return null;
  return PAY_BY_KEY.get(normKey(v).replace(/\s/g, '')) ?? null;
}

/**
 * Yüzde → baz puan ortak ayrıştırıcısı. Sayı (yüzde biçimli hücrede 0,6 = %60), "%60", "60", "59,5".
 * `decimals`: yüzdede izin verilen en çok ondalık; `min`: en küçük baz puan.
 */
function percentToBp(v: Scalar, percentFormat: boolean, decimals: number, min: number): number | null {
  let pct: number;
  if (typeof v === 'number') {
    pct = percentFormat ? v * 100 : v;
  } else if (typeof v === 'string') {
    const s = v.replace(/[%\s ]/g, '');
    if (!new RegExp(`^\\d{1,3}(?:[.,]\\d{1,${decimals}})?$`).test(s)) return null;
    pct = Number(s.replace(',', '.'));
  } else {
    return null;
  }
  if (!Number.isFinite(pct)) return null;
  const bp = Math.round(pct * 100);
  if (Math.abs(pct * 100 - bp) > 1e-6 || bp < min || bp > 10000) return null;
  // Ondalık sınırı sayı hücresinde de geçerli (ör. 12,34 → en çok 1 ondalık için hata).
  const unit = 10 ** (2 - decimals);
  if (bp % unit !== 0) return null;
  return bp;
}

/** Efor yüzdesi → baz puan (1..10000). En çok 2 ondalık yüzde (1 bp hassasiyet). */
export const toBp = (v: Scalar, percentFormat = false): number | null => percentToBp(v, percentFormat, 2, 1);

/** ARGE % → baz puan (0..10000). 0 dahil; en çok 1 ondalık yüzde ("12,5" tamam, "12,55" hata). */
export const toRdBp = (v: Scalar, percentFormat = false): number | null => percentToBp(v, percentFormat, 1, 0);

// ---- Çalışma kitabı ----

/** Başlık karşılaştırması: parantezli açıklama yok sayılır ("İşe Başlama" = "İşe Başlama (GG.AA.YYYY)"). */
const headerKey = (s: string) => normKey(s.replace(/\(.*\)/g, ''));

interface RowReader {
  row: number;
  /** Sütun adına göre tekil değer; formül sonucu yoksa biçim hatası yazar ve `undefined` döner. */
  get(col: string): Scalar | undefined;
  numFmt(col: string): string;
}

class Collector {
  readonly errors: ImportError[] = [];
  add(sheet: string, row: number, column: string, code: ImportErrorCode, message: string): void {
    this.errors.push({ sheet, row, column, code, message });
  }
}

const TEXT_MAX = 200;
const LONG_MAX = 2000;

/**
 * Sayfayı satır satır okur: başlık denetlenir (uymazsa satırlar okunmaz), boş satırlar atlanır. Zorunlu sayfa yoksa hata.
 * `fn` her veri satırı için çağrılır.
 */
function readSheet(
  wb: ExcelJS.Workbook, sheet: string, requiredCols: readonly string[], out: Collector, fn: (r: RowReader) => void,
  optionalCols: readonly string[] = [], o: { optional?: boolean } = {},
): void {
  const ws = wb.worksheets.find((w) => normKey(w.name) === normKey(sheet));
  if (!ws) {
    if (!o.optional) out.add(sheet, 0, '', 'required', `"${sheet}" sayfası bulunamadı`);
    return;
  }
  const head = ws.getRow(1);
  let headerOk = true;
  const cols: string[] = [...requiredCols];
  requiredCols.forEach((c, i) => {
    const v = cellScalar(head.getCell(i + 1).value);
    if (typeof v !== 'string' || headerKey(v) !== headerKey(c)) {
      out.add(sheet, 1, c, 'format', `${i + 1}. sütunun başlığı "${c}" olmalı`);
      headerOk = false;
    }
  });
  // İsteğe bağlı sondaki sütunlar: başlık hücresi boşsa sütun yok (satırlarda `get` → null); adı tam eşleşiyorsa okunur;
  // adı sütunun ilk sözcüğüyle başlıyor ama eşleşmiyorsa ("ARGE", "ARGE oranı") biçim hatası; ilgisiz başlık (ör. "Not")
  // eskisi gibi yok sayılır (sütun okunmaz, hata yok).
  optionalCols.forEach((c, j) => {
    const i = requiredCols.length + j;
    const v = cellScalar(head.getCell(i + 1).value);
    if (v === null || (typeof v === 'string' && v.trim() === '')) return;
    const key = typeof v === 'string' ? headerKey(v) : null;
    if (key !== null && key === headerKey(c)) { cols.push(c); return; }
    if (key !== null && key.startsWith(headerKey(c).split(' ')[0]!)) {
      out.add(sheet, 1, c, 'format', `${i + 1}. sütunun başlığı "${c}" olmalı (sütun kullanılmıyorsa başlığı boş bırakın)`);
      headerOk = false;
    }
  });
  if (!headerOk) return;

  let count = 0;
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1 || count > MAX_ROWS) return;
    const vals = cols.map((_, i) => row.getCell(i + 1).value);
    if (vals.every((v) => { const s = cellScalar(v); return s === null || (typeof s === 'string' && s.trim() === ''); })) return;
    if (++count > MAX_ROWS) {
      out.add(sheet, n, cols[0]!, 'format', `Sayfada en çok ${MAX_ROWS} satır olabilir`);
      return;
    }
    const reported = new Set<string>();
    fn({
      row: n,
      get(col) {
        const i = cols.indexOf(col);
        if (i < 0) return null; // sütun dosyada yok
        const s = cellScalar(vals[i]);
        if (s === undefined && !reported.has(col)) {
          reported.add(col);
          out.add(sheet, n, col, 'format', 'Formül sonucu ya da hata değeri okunamadı; hücreye değeri yazın');
        }
        return s;
      },
      numFmt(col) {
        return row.getCell(cols.indexOf(col) + 1).numFmt ?? '';
      },
    });
  });
}

/** Ortak alan okuyucular: hata yazıp `undefined` döner. */
function fields(sheet: string, r: RowReader, out: Collector) {
  const text = (col: string, o: { required?: boolean; max?: number } = {}): string | null | undefined => {
    const v = r.get(col);
    if (v === undefined) return undefined;
    const s = toText(v);
    if (s === null) { out.add(sheet, r.row, col, 'format', 'Metin bekleniyor'); return undefined; }
    if (s === '') {
      if (o.required) { out.add(sheet, r.row, col, 'required', `"${col}" boş olamaz`); return undefined; }
      return null;
    }
    if (s.length > (o.max ?? TEXT_MAX)) { out.add(sheet, r.row, col, 'format', `En çok ${o.max ?? TEXT_MAX} karakter`); return undefined; }
    return s;
  };
  const isBlank = (col: string) => {
    const v = r.get(col);
    return v === null || (typeof v === 'string' && v.trim() === '');
  };
  return { text, isBlank };
}

/** Çalışma kitabını okur. Kapsayıcı geçersizse (zip değil, bozuk, makro, sıkıştırma bombası) 400 invalidFile fırlatır. */
export async function parseWorkbook(buf: Buffer): Promise<{ org: ImportedOrg; errors: ImportError[] }> {
  assertSafeXlsx(buf);
  const wb = new ExcelJS.Workbook();
  try {
    // exceljs d.ts kendi `Buffer` arayüzünü (ArrayBuffer) bildirir; çalışma anında Node Buffer kabul edilir.
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new AppError(400, 'invalidFile');
  }

  const out = new Collector();
  const org: ImportedOrg = { hospitals: [], departments: [], units: [], people: [], efforts: [] };

  // Hastaneler
  {
    const sh = SHEET.hospitals;
    const [cCode, cName, cDist, cSort] = COLS.hospitals;
    const seen = new Map<string, number>();
    readSheet(wb, sh, COLS.hospitals, out, (r) => {
      const f = fields(sh, r, out);
      const code = f.text(cCode, { required: true, max: 20 });
      const name = f.text(cName, { required: true });
      let isDistributor: boolean | null = null;
      if (!f.isBlank(cDist)) {
        const v = r.get(cDist);
        if (v !== undefined) { isDistributor = toBool(v); if (isDistributor === null) out.add(sh, r.row, cDist, 'format', 'Evet ya da Hayır yazın'); }
      }
      let sortOrder: number | null = null;
      if (!f.isBlank(cSort)) {
        const v = r.get(cSort);
        const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
        if (Number.isInteger(n) && n >= 0 && n <= 100_000) sortOrder = n;
        else if (v !== undefined) out.add(sh, r.row, cSort, 'format', '0 ile 100000 arası tam sayı yazın');
      }
      if (!code || !name) return;
      const k = normKey(code);
      if (seen.has(k)) { out.add(sh, r.row, cCode, 'duplicate', `"${code}" kodu ${seen.get(k)}. satırda da var`); return; }
      seen.set(k, r.row);
      org.hospitals.push({ row: r.row, code, name, isDistributor, sortOrder });
    });
  }

  // Departmanlar
  {
    const sh = SHEET.departments;
    const [cName, cDesc, cHead] = COLS.departments;
    const seen = new Map<string, number>();
    readSheet(wb, sh, COLS.departments, out, (r) => {
      const f = fields(sh, r, out);
      const name = f.text(cName, { required: true });
      const description = f.text(cDesc, { max: LONG_MAX });
      const head = f.text(cHead, { max: 50 });
      if (!name || description === undefined || head === undefined) return;
      const k = normKey(name);
      if (seen.has(k)) { out.add(sh, r.row, cName, 'duplicate', `"${name}" departmanı ${seen.get(k)}. satırda da var`); return; }
      seen.set(k, r.row);
      org.departments.push({ row: r.row, name, description, headEmployeeNo: head });
    });
  }

  // Birimler
  {
    const sh = SHEET.units;
    const [cDept, cName, cDesc, cHead] = COLS.units;
    const seen = new Map<string, number>();
    readSheet(wb, sh, COLS.units, out, (r) => {
      const f = fields(sh, r, out);
      const dept = f.text(cDept, { required: true });
      const name = f.text(cName, { required: true });
      const description = f.text(cDesc, { max: LONG_MAX });
      const head = f.text(cHead, { max: 50 });
      if (!dept || !name || description === undefined || head === undefined) return;
      const k = `${normKey(dept)}\u0000${normKey(name)}`;
      if (seen.has(k)) { out.add(sh, r.row, cName, 'duplicate', `"${name}" birimi bu departmanda ${seen.get(k)}. satırda da var`); return; }
      seen.set(k, r.row);
      org.units.push({ row: r.row, departmentName: dept, name, description, headEmployeeNo: head });
    });
  }

  // Personel
  {
    const sh = SHEET.people;
    const [cNo, cFirst, cLast, cTitle, cDept, cUnit, cMgr, cHosp, cStart, cType, cAmount, cSgk, cSpecial] = COLS.people;
    const [cRd] = OPTIONAL_COLS.people;
    const seen = new Map<string, number>();
    readSheet(wb, sh, COLS.people, out, (r) => {
      const f = fields(sh, r, out);
      const employeeNo = f.text(cNo, { required: true, max: 50 });
      const firstName = f.text(cFirst, { required: true });
      const lastName = f.text(cLast, { required: true });
      const title = f.text(cTitle);
      const dept = f.text(cDept, { required: true });
      const unit = f.text(cUnit);
      const mgr = f.text(cMgr, { max: 50 });
      const hosp = f.text(cHosp, { required: true, max: 20 });
      const special = f.text(cSpecial);

      const typed = <T>(col: string, conv: (v: Scalar) => T | null, msg: string): T | undefined => {
        if (f.isBlank(col)) { out.add(sh, r.row, col, 'required', `"${col}" boş olamaz`); return undefined; }
        const v = r.get(col);
        if (v === undefined) return undefined;
        const x = conv(v);
        if (x === null) { out.add(sh, r.row, col, 'format', msg); return undefined; }
        return x;
      };
      const startDate = f.isBlank(cStart) ? null : typed(cStart, toIsoDate, 'Geçerli bir tarih yazın (GG.AA.YYYY)');
      const payType = typed(cType, toPayType, 'Net, Emekli SGDP, Brüt ya da Doğrudan Maliyet yazın');
      const payAmount = typed(cAmount, toKurus, 'Tutar Türkçe biçimde olmalı (ör. 12.500,00); binlik ayırıcı nokta, ondalık virgül; en çok 1.000.000.000,00');
      let sgkIncentive: boolean | null = null;
      let sgkOk = true;
      if (!f.isBlank(cSgk)) {
        const v = r.get(cSgk);
        sgkOk = v !== undefined;
        if (v !== undefined) {
          sgkIncentive = toBool(v);
          if (sgkIncentive === null) { out.add(sh, r.row, cSgk, 'format', 'Evet ya da Hayır yazın'); sgkOk = false; }
        }
      }

      let rdBp: number | null = null;
      let rdOk = true;
      if (!f.isBlank(cRd)) {
        const v = r.get(cRd);
        rdOk = v !== undefined;
        if (v !== undefined) {
          rdBp = toRdBp(v, r.numFmt(cRd).includes('%'));
          if (rdBp === null) { out.add(sh, r.row, cRd, 'format', 'ARGE % için 0 ile 100 arasında yüzde yazın (en çok 1 ondalık, ör. 12,5)'); rdOk = false; }
        }
      }

      if (!employeeNo || !firstName || !lastName || title === undefined || !dept || unit === undefined || mgr === undefined || !hosp
        || special === undefined || startDate === undefined || payType === undefined || payAmount === undefined || !sgkOk || !rdOk) {
        if (employeeNo && !seen.has(employeeNo)) seen.set(employeeNo, r.row); // sonraki yinelenme yine raporlansın
        return;
      }
      if (seen.has(employeeNo)) { out.add(sh, r.row, cNo, 'duplicate', `${employeeNo} sicili ${seen.get(employeeNo)}. satırda da var`); return; }
      seen.set(employeeNo, r.row);
      org.people.push({
        row: r.row, employeeNo, firstName, lastName, title: title ?? '', departmentName: dept, unitName: unit, managerEmployeeNo: mgr,
        payrollHospitalCode: hosp, startDate, payType, payAmount, sgkIncentive, specialCase: special, rdBp,
      });
    }, OPTIONAL_COLS.people);
  }

  // Efor
  {
    const sh = SHEET.effort;
    const [cNo, cHosp, cPct] = COLS.effort;
    const seen = new Map<string, number>();
    readSheet(wb, sh, COLS.effort, out, (r) => {
      const f = fields(sh, r, out);
      const employeeNo = f.text(cNo, { required: true, max: 50 });
      const hospitalCode = f.text(cHosp, { required: true, max: 20 });
      let bp: number | undefined;
      if (f.isBlank(cPct)) out.add(sh, r.row, cPct, 'required', '"Yüzde" boş olamaz');
      else {
        const v = r.get(cPct);
        if (v !== undefined) {
          const x = toBp(v, r.numFmt(cPct).includes('%'));
          if (x === null) out.add(sh, r.row, cPct, 'format', '0 ile 100 arasında yüzde yazın (en çok 2 ondalık)');
          else bp = x;
        }
      }
      if (!employeeNo || !hospitalCode || bp === undefined) return;
      const k = `${employeeNo}\u0000${normKey(hospitalCode)}`;
      if (seen.has(k)) { out.add(sh, r.row, cHosp, 'duplicate', `${employeeNo} için bu hastane ${seen.get(k)}. satırda da var`); return; }
      seen.set(k, r.row);
      org.efforts.push({ row: r.row, employeeNo, hospitalCode, bp });
    }, [], { optional: true }); // Efor sayfası yoksa var olan kişilerin eforu korunur
  }

  return { org, errors: out.errors };
}
