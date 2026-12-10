// Bütçe Excel ayrıştırıcısı: OPEX ya da CAPEX .xlsx → SourceRow[] + kur tablosu.
// Yalnız hücre değerleri okunur; formülde önbellekteki sonuç kullanılır (sonuç yoksa/hata ise boş sayılır, çökmez).
// Hata iletileri ve uyarılar hücre değeri (tutar, ad) içermez.
import { normalizeCurrency, vendorFromOpex, type BudgetKind, type Currency, type FxTable, type SourceRow } from '@os/domain';
import ExcelJS from 'exceljs';
import { AppError } from '../errors.ts';
import { cellScalar, normKey, toText, type Scalar } from '../excel/parse.ts';
import { assertSafeXlsx } from '../excel/zip.ts';

export interface BudgetSkipped { sheet: string; row: number; reason: 'negative' | 'unknownCurrency' | 'noFx' | 'noName' }
export interface BudgetWarning { sheet: string; row: number; code: 'capexMarkedOpex' | 'formulaNoResult' | 'notANumber' }

export interface ParsedBudget {
  kind: BudgetKind;
  fx: FxTable;
  rows: SourceRow[];
  skipped: BudgetSkipped[];
  warnings: BudgetWarning[];
  /** Ad boş ya da başlık tekrarı olan (şablon) satırların sayısı; sessizce atlanır. */
  skippedTemplate: number;
  /** Sayfa öneklerinin tekrarsız listesi, sayfa sırasıyla. */
  prefixes: string[];
  /** Okunan veri sayfası sayısı (Özet ve Parametreler hariç). */
  sheets: number;
}

const MONTHS = 12;
const PARAMS_SHEET = 'parametreler';

/** Sayfa adı sonundaki grup: [son sözcükler (normKey), tür]. Uzun olan önce denenir. */
const GROUPS: { words: string[]; kind: BudgetKind }[] = [
  { words: ['bt', 'bakım'], kind: 'opex' },
  { words: ['bt', 'eğitim'], kind: 'opex' },
  { words: ['donanım'], kind: 'capex' },
  { words: ['yazılım'], kind: 'capex' },
];

/** Aylık blokların 1. satırdaki grup adları. */
const BLOCK = { price: 'br. fiyat', qty: 'adet', tl: 'tutar (tl)' } as const;

const H = {
  costCenter: 'maliyet merkezi',
  requester: 'talep eden',
  capexName: 'açıklama',
  capexCat: 'kategori',
  priority: 'öncelik',
  currency: 'para birimi',
  tip1: 'ana kategori',
  tip2: 'alt kategori',
  opexName: 'bütçe kalem adı',
  runGrow: 'maliyet türü',
  billing: 'faturalayan',
  billingOther: 'faturalayan diğer ise giriniz',
  supplier: 'üretici / tedarikçi / hizmet sağlayıcı',
  supplierOther: 'tedarikçi diğer ise giriniz',
} as const;

const REQUIRED: Record<BudgetKind, string[]> = {
  capex: [H.costCenter, H.requester, H.capexName, H.capexCat, H.priority, H.currency],
  opex: [
    H.costCenter, H.tip1, H.tip2, H.opexName, H.runGrow, H.billing, H.billingOther, H.supplier, H.supplierOther,
    H.priority, H.currency,
  ],
};

/** OPEX'te bir SourceRow alanına ya da firma kuralına girdi olan başlıklar; kalanlar `details`'e gider. */
const OPEX_MAPPED = new Set<string>([
  H.costCenter, H.tip1, H.tip2, H.opexName, H.runGrow, H.billing, H.billingOther, H.supplier, H.supplierOther,
  H.priority, H.currency,
]);

interface SheetInfo { name: string; kind: BudgetKind; prefix: string; group: string }

function classify(name: string): SheetInfo | null {
  const key = normKey(name);
  if (key === PARAMS_SHEET || key.includes('özet')) return null;
  const tokens = name.trim().split(/\s+/);
  for (const g of GROUPS) {
    const n = g.words.length;
    if (tokens.length <= n) continue;
    if (tokens.slice(-n).map(normKey).join(' ') === g.words.join(' ')) {
      return { name, kind: g.kind, prefix: tokens.slice(0, -n).join(' '), group: tokens.slice(-n).join(' ') };
    }
  }
  return null;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const fmtDate = (d: Date): string => `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;

/** Hücreyi metne çevirir; sonuçsuz formül/hata değeri ('' + `noResult`). */
function cellText(v: ExcelJS.CellValue): { text: string; noResult: boolean } {
  const s = cellScalar(v);
  if (s === undefined) return { text: '', noResult: true };
  if (s instanceof Date) return { text: Number.isNaN(s.getTime()) ? '' : fmtDate(s), noResult: false };
  if (typeof s === 'boolean') return { text: s ? 'Evet' : 'Hayır', noResult: false };
  return { text: toText(s) ?? '', noResult: false };
}

/** tr-TR sayı metni: "12,5", "1.250", "1.250,50". "12.5" gibi belirsiz biçimler kabul edilmez. */
const TR_NUMBER = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/;

/**
 * Fiyat/adet hücresi: sayı → sayı; boş → 0; sonuçsuz formül/hata → 0 + `formula`;
 * sonlu olmayan sayı ya da tr-TR biçiminde olmayan metin → 0 + `notNumber`.
 */
function cellNumber(raw: ExcelJS.CellValue): { n: number; formula: boolean; notNumber: boolean } {
  const s: Scalar | undefined = cellScalar(raw);
  const ok = (n: number) => ({ n, formula: false, notNumber: false });
  if (s === undefined) return { n: 0, formula: true, notNumber: false };
  if (s === null) return ok(0);
  if (typeof s === 'number') return Number.isFinite(s) ? ok(s) : { n: 0, formula: false, notNumber: true };
  if (typeof s === 'string') {
    const t = s.trim();
    if (t === '') return ok(0);
    if (TR_NUMBER.test(t)) return ok(Number(t.replace(/\./g, '').replace(',', '.')));
  }
  return { n: 0, formula: false, notNumber: true };
}

const isEmptyCell = (v: ExcelJS.CellValue): boolean => {
  const s = cellScalar(v);
  return s === null || (typeof s === 'string' && s.trim() === '');
};

/** Excel TL hücresi → kuruş; boş, sonuçsuz formül, hata ya da sayı olmayan → null. */
function cellKurus(v: ExcelJS.CellValue): number | null {
  const s = cellScalar(v);
  if (typeof s !== 'number' || !Number.isFinite(s)) return null;
  const k = Math.round(Number((s * 100).toPrecision(15)));
  return Number.isSafeInteger(k) ? k : null;
}

const micro = (rate: number): number => Math.round(Number((rate * 1e6).toPrecision(15)));

/** "Parametreler": "Ocak" başlığının solundaki sütunda USD/EUR/GPB/GBP yazan satırların 12 aylık kuru. */
function readFx(ws: ExcelJS.Worksheet | undefined): { found: boolean; fx: FxTable } {
  const zeros = (): number[] => Array.from({ length: MONTHS }, () => 0);
  const fx: FxTable = { TRY: Array.from({ length: MONTHS }, () => 1_000_000), USD: zeros(), EUR: zeros(), GBP: zeros() };
  if (!ws) return { found: false, fx };
  let ocak = 0;
  let ocakRow = 0;
  const maxRow = Math.min(50, ws.rowCount);
  find: for (let r = 1; r <= maxRow; r++) {
    for (let c = 1; c <= ws.columnCount; c++) {
      if (normKey(cellText(ws.getRow(r).getCell(c).value).text) === 'ocak') { ocak = c; ocakRow = r; break find; }
    }
  }
  if (ocak < 2) return { found: false, fx };
  const seen = new Set<Currency>();
  for (let r = ocakRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const label = normKey(cellText(row.getCell(ocak - 1).value).text);
    const cur: Currency | null = label === 'usd' ? 'USD' : label === 'eur' ? 'EUR' : label === 'gbp' || label === 'gpb' ? 'GBP' : null;
    if (cur === null || seen.has(cur)) continue;
    const rates: number[] = [];
    for (let i = 0; i < MONTHS; i++) {
      const s = cellScalar(row.getCell(ocak + i).value);
      if (typeof s !== 'number' || !Number.isFinite(s) || s <= 0) break;
      rates.push(micro(s));
    }
    if (rates.length !== MONTHS || !rates.every((x) => Number.isSafeInteger(x) && x > 0)) continue; // eksik kur: para birimi yok sayılır
    seen.add(cur);
    fx[cur] = rates;
  }
  return { found: seen.size > 0, fx };
}

interface Layout {
  desc: Map<string, number>;
  /** Özgün başlık metni, sütun sırasıyla (açıklayıcı sütunlar). */
  descHeaders: { key: string; label: string; col: number }[];
  price: number;
  qty: number;
  tl: number | null;
  /** Sütun başlıklarının satırı (1 tabanlı); veri sonraki satırdan başlar. */
  header: number;
}

const bad = (): AppError => new AppError(400, 'invalidFile');

/** Başlık satırı ilk kaç satırda aranır. */
const HEADER_SCAN_ROWS = 20;

function layoutOf(ws: ExcelJS.Worksheet, kind: BudgetKind): Layout {
  const cols = ws.columnCount;
  const textAt = (r: number, c: number): string => cellText(ws.getRow(r).getCell(c).value).text;
  /** Bir sütunun `row`'un üstündeki en yakın boş olmayan etiketi (yoksa ''), normalize. */
  const groupOf = (row: number, c: number): string => {
    for (let r = row - 1; r >= 1; r--) {
      const t = textAt(r, c);
      if (t !== '') return normKey(t);
    }
    return '';
  };
  const isBlockLabel = (g: string): boolean => g === BLOCK.price || g === BLOCK.qty || g === BLOCK.tl;

  // Başlık satırı H: ilk 20 satırda, bir blok grup etiketinin altında "ocak" olan hücreyi taşıyan ilk satır.
  let header = 0;
  const maxScan = Math.min(HEADER_SCAN_ROWS, ws.rowCount);
  for (let r = 2; r <= maxScan && header === 0; r++) {
    for (let c = 1; c <= cols; c++) {
      if (normKey(textAt(r, c)) === 'ocak' && isBlockLabel(groupOf(r, c))) { header = r; break; }
    }
  }
  if (header === 0) throw bad();

  const blockStart: Record<string, number> = {};
  const inBlock = new Set<number>();
  for (let c = 1; c <= cols; c++) {
    const g = groupOf(header, c);
    if (normKey(textAt(header, c)) === 'ocak' && isBlockLabel(g) && blockStart[g] === undefined) blockStart[g] = c;
  }
  for (const s of Object.values(blockStart)) for (let i = 0; i < MONTHS + 1; i++) inBlock.add(s + i);
  const desc = new Map<string, number>();
  const descHeaders: Layout['descHeaders'] = [];
  for (let c = 1; c <= cols; c++) {
    // Açıklayıcı sütunlarda başlığın üstünde etiket yoktur; aylık bloklarda (okunmayanlar dahil) grup etiketi vardır.
    if (inBlock.has(c) || groupOf(header, c) !== '') continue;
    const label = textAt(header, c);
    if (label === '') continue;
    const key = normKey(label);
    if (desc.has(key)) continue;
    desc.set(key, c);
    descHeaders.push({ key, label, col: c });
  }
  for (const h of REQUIRED[kind]) if (!desc.has(h)) throw bad();
  const price = blockStart[BLOCK.price];
  const qty = blockStart[BLOCK.qty];
  if (price === undefined || qty === undefined) throw bad();
  return { desc, descHeaders, price, qty, tl: blockStart[BLOCK.tl] ?? null, header };
}

export async function parseBudgetWorkbook(buf: Buffer): Promise<ParsedBudget> {
  assertSafeXlsx(buf);
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw bad();
  }

  const sheets: SheetInfo[] = [];
  for (const ws of wb.worksheets) {
    const info = classify(ws.name);
    if (info && info.prefix !== '') sheets.push(info);
  }
  const kinds = new Set(sheets.map((s) => s.kind));
  if (kinds.size !== 1) throw new AppError(400, 'budgetUnknownKind');
  const kind: BudgetKind = sheets[0]!.kind;

  const { found: hasFx, fx } = readFx(wb.worksheets.find((w) => normKey(w.name) === PARAMS_SHEET));

  const rows: SourceRow[] = [];
  const skipped: BudgetSkipped[] = [];
  const warnings: BudgetWarning[] = [];
  const prefixes: string[] = [];
  let skippedTemplate = 0;
  let needsFx = false;

  for (const info of sheets) {
    if (!prefixes.includes(info.prefix)) prefixes.push(info.prefix);
    const ws = wb.getWorksheet(info.name)!;
    const lay = layoutOf(ws, kind);
    const at = (row: ExcelJS.Row, key: string): ExcelJS.CellValue => row.getCell(lay.desc.get(key)!).value;

    for (let r = lay.header + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      let noResult = false;
      const text = (key: string): string => {
        const t = cellText(at(row, key));
        if (t.noResult) noResult = true;
        return t.text;
      };

      // Tamamen boş satır (biçimli ama değersiz; yalnız formüllü açıklayıcı/tutar hücreleri sayılmaz): hiç değerlendirilmez.
      const isFormula = (v: ExcelJS.CellValue): boolean => v !== null && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v);
      let blank = true;
      for (const h of lay.descHeaders) {
        const v = row.getCell(h.col).value;
        if (!isFormula(v) && !isEmptyCell(v)) { blank = false; break; }
      }
      if (blank) {
        for (let i = 0; i < MONTHS && blank; i++) {
          if (!isEmptyCell(row.getCell(lay.price + i).value) || !isEmptyCell(row.getCell(lay.qty + i).value)) blank = false;
        }
      }
      if (blank) continue;

      const name = text(kind === 'opex' ? H.opexName : H.capexName);
      const price: number[] = [];
      const qty: number[] = [];
      let notNumber = false;
      let hasAmount = false;
      for (let i = 0; i < MONTHS; i++) {
        const p = cellNumber(row.getCell(lay.price + i).value);
        const q = cellNumber(row.getCell(lay.qty + i).value);
        if (p.formula || q.formula) noResult = true;
        if (p.notNumber || q.notNumber) notNumber = true;
        if (p.n !== 0 || q.n !== 0 || p.formula || q.formula || p.notNumber || q.notNumber) hasAmount = true;
        price.push(p.n);
        qty.push(q.n);
      }
      // Şablon/başlık tekrarı: açıklayıcı hücre kendi sütun başlığıyla aynı; ya da ad boş ve tutar yok.
      let template = false;
      for (const h of lay.descHeaders) {
        const t = cellText(row.getCell(h.col).value).text;
        if (t !== '' && normKey(t) === h.key) { template = true; break; }
      }
      if (!template && name === '' && !hasAmount) template = true;
      if (template) { skippedTemplate++; continue; }
      if (name === '') { skipped.push({ sheet: info.name, row: r, reason: 'noName' }); continue; }

      let tl: number[] | null = null;
      if (lay.tl !== null) {
        const cells = Array.from({ length: MONTHS }, (_, i) => cellKurus(row.getCell(lay.tl! + i).value));
        if (cells.some((x) => x !== null)) tl = cells.map((x) => x ?? 0);
      }

      const costCenter = text(H.costCenter);
      const priority = text(H.priority);
      const currencyRaw = text(H.currency);
      let tip1: string;
      let tip2: string;
      let vendor: string | null = null;
      let runGrow: string | null = null;
      const details: Record<string, string> = {};
      if (kind === 'opex') {
        tip1 = text(H.tip1);
        tip2 = text(H.tip2);
        vendor = vendorFromOpex(text(H.billing), text(H.billingOther), text(H.supplier), text(H.supplierOther));
        runGrow = text(H.runGrow) || null;
        for (const h of lay.descHeaders) {
          if (OPEX_MAPPED.has(h.key)) continue;
          const t = cellText(row.getCell(h.col).value);
          if (t.noResult) noResult = true;
          if (t.text !== '') details[h.label] = t.text;
        }
      } else {
        tip1 = info.group;
        tip2 = text(H.capexCat);
        const who = text(H.requester);
        if (who !== '') details['Talep Eden'] = who;
      }

      const pending: BudgetWarning['code'][] = [];
      if (noResult) pending.push('formulaNoResult');
      if (notNumber) pending.push('notANumber');
      if (kind === 'opex' && runGrow !== null && /capex\s*$/.test(normKey(runGrow))) pending.push('capexMarkedOpex');

      if (price.some((x) => x < 0) || qty.some((x) => x < 0)) {
        skipped.push({ sheet: info.name, row: r, reason: 'negative' });
        continue;
      }
      const currency = normalizeCurrency(currencyRaw);
      if (currency === null) {
        skipped.push({ sheet: info.name, row: r, reason: 'unknownCurrency' });
        continue;
      }
      if (currency !== 'TRY') {
        if (!hasFx) needsFx = true;
        else if (fx[currency].every((x) => x === 0)) {
          skipped.push({ sheet: info.name, row: r, reason: 'noFx' });
          continue;
        }
      }

      for (const code of pending) warnings.push({ sheet: info.name, row: r, code });
      rows.push({
        kind, sheet: info.name, row: r, prefix: info.prefix, sheetGroup: info.group, costCenter, name, tip1, tip2,
        vendor, priority: priority || null, runGrow, currency, price, qty, excelTry: tl, details,
      });
    }
  }

  if (needsFx) throw new AppError(400, 'budgetNoFx');
  return { kind, fx, rows, skipped, warnings, skippedTemplate, prefixes, sheets: sheets.length };
}
