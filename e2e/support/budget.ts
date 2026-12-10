// Bütçe e2e yardımcıları: sentetik OPEX/CAPEX dosyaları (tests/helpers/budgetXlsx.ts ile geçici klasörde üretilir, commit
// edilmez; gerçek veri yok), hastane kurulumu, önizleme sorularını cevaplama, tr-TR para ayrıştırma ve beklenen toplamlar.
// Beklenen tutarlar arayüzden değil, buradaki girdilerden hesaplanır (kuruş, tamsayı).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { buildBudgetBook, type BudgetRowSpec } from '../../tests/helpers/budgetXlsx.ts';
import { BASE, USERS, type Role } from './env.ts';
import { api, press } from './fixtures.ts';

/** Bütçe yılı: arayüzün varsayılanı (web/src/budget/years.ts DEFAULT_BUDGET_YEAR). */
export const YEAR = 2027;

// ---------------------------------------------------------------- para

/** "₺1.234,56" / "-₺1,00" / "−₺1,00" → kuruş. */
export function parseMoney(s: string): number {
  const neg = /[-−]/.test(s);
  const [whole = '', frac = ''] = s.replace(/[^\d,]/g, '').split(',');
  const k = Number(whole || '0') * 100 + Number(`${frac}00`.slice(0, 2));
  return neg ? -k : k;
}

/** Metindeki ilk tam tutar ("₺…,dd") kuruş olarak. */
export function moneyIn(s: string): number {
  const m = /[-−]?₺\s*[\d.]+,\d{2}/.exec(s);
  if (!m) throw new Error(`metinde tutar yok: ${s}`);
  return parseMoney(m[0]);
}

/** Bir öğenin title özniteliği (tam tutar) kuruş olarak. */
export async function titleMoney(l: Locator): Promise<number> {
  const t = await l.getAttribute('title');
  if (t === null) throw new Error('title yok');
  return parseMoney(t);
}

// ---------------------------------------------------------------- sentetik veri

/** Tutarlar TL (tam lira); aylık fiyat × adet. `excelMonthly` verilmezse Excel TL = hesaplanan. */
export interface Spec {
  name: string;
  hospital: 'AH' | 'KUH';
  group: string;
  vendor: string | null;
  price: number;
  /** Excel "Tutar (TL)" aylık; hesaplanandan farklıysa fark sorusu çıkar. */
  excelMonthly?: number;
}

export const OPEX_ROWS: readonly Spec[] = [
  { name: 'Hasta kayıt sistemi', hospital: 'AH', group: 'Yazılım', vendor: 'Acme Yazılım', price: 10000 },
  { name: 'Güvenlik duvarı bakımı', hospital: 'AH', group: 'Ağ', vendor: 'Zeta Ağ', price: 5000, excelMonthly: 5500 },
  { name: 'Bulut depolama', hospital: 'AH', group: 'Bulut', vendor: 'Acme Yazılım', price: 8000 },
  { name: 'Radyoloji lisansı', hospital: 'KUH', group: 'Yazılım', vendor: 'Medisoft', price: 20000 },
  { name: 'Yedekleme hizmeti', hospital: 'KUH', group: 'Bulut', vendor: 'Acme Yazılım', price: 3000, excelMonthly: 3300 },
];

/** CAPEX: tek aya düşen tutar (month 1-12); sayfa grubu Tip 1, kategori Tip 2. Firma yok. */
export interface CapexSpec { name: string; hospital: 'AH' | 'KUH'; sheet: 'Donanım' | 'Yazılım'; category: string; month: number; amount: number }
export const CAPEX_ROWS: readonly CapexSpec[] = [
  { name: 'Sunucu yenileme', hospital: 'AH', sheet: 'Donanım', category: 'Sunucu', month: 3, amount: 600000 },
  { name: 'Yeni PACS modülü', hospital: 'KUH', sheet: 'Yazılım', category: 'Lisans', month: 6, amount: 250000 },
];

export type Decision = 'computed' | 'excel' | { manual: string; kurus: number };

const kurus = (tl: number) => tl * 100;
/** Fark sorusu olan satır: Excel TL hesaplanandan farklı. */
export const hasQuestion = (r: Spec) => r.excelMonthly !== undefined && r.excelMonthly !== r.price;
/** Satırın yıllık tutarı (kuruş) verilen karara göre. */
export function opexAnnual(r: Spec, d: Decision = 'excel'): number {
  if (!hasQuestion(r) || d === 'computed') return kurus(r.price * 12);
  if (d === 'excel') return kurus((r.excelMonthly ?? r.price) * 12);
  return d.kurus;
}
export const capexAnnual = (r: CapexSpec): number => kurus(r.amount);

export type Decisions = Partial<Record<string, Decision>>;
export const decisionOf = (r: Spec, ds: Decisions): Decision => ds[r.name] ?? 'excel';
export const opexTotal = (ds: Decisions = {}, rows: readonly Spec[] = OPEX_ROWS): number => rows.reduce((s, r) => s + opexAnnual(r, decisionOf(r, ds)), 0);
export const capexTotal = (rows: readonly CapexSpec[] = CAPEX_ROWS): number => rows.reduce((s, r) => s + capexAnnual(r), 0);

const sheetRows = (rows: readonly Spec[], prefix: string): BudgetRowSpec[] => rows.filter((r) => r.hospital === prefix).map((r) => ({
  fields: {
    'Maliyet Merkezi': `${prefix}-MM`, 'Ana Kategori': r.group, 'Alt Kategori': 'Genel', 'Bütçe Kalem Adı': r.name,
    ...(r.vendor ? { Faturalayan: r.vendor } : {}),
  },
  currency: 'TL',
  price: r.price,
  qty: 1,
  tl: Array.from({ length: 12 }, () => r.excelMonthly ?? r.price),
}));

const capexSheetRows = (rows: readonly CapexSpec[], prefix: string, sheet: string): BudgetRowSpec[] => rows
  .filter((r) => r.hospital === prefix && r.sheet === sheet)
  .map((r) => {
    const cells = Array.from({ length: 12 }, (_, i) => (i + 1 === r.month ? r.amount : null));
    const ones = Array.from({ length: 12 }, (_, i) => (i + 1 === r.month ? 1 : null));
    return {
      fields: { 'Maliyet Merkezi': `${prefix}-MM`, 'Talep Eden': 'Örnek Talep', Açıklama: r.name, Kategori: r.category, Öncelik: '1. Öncelik' },
      currency: 'TL',
      price: cells,
      qty: ones,
      tl: cells,
    };
  });

export interface Files { opex: string; capex: string }
let cached: Files | null = null;
let dir: string | null = null;

/** Sentetik dosyalar geçici klasörde, süreç başına bir kez üretilir; süreç çıkarken silinir. */
export async function budgetFiles(): Promise<Files> {
  if (cached) return cached;
  dir = mkdtempSync(join(tmpdir(), 'e2e-butce-'));
  mkdirSync(dir, { recursive: true });
  const opex = await buildBudgetBook({
    kind: 'opex',
    sheets: [
      { name: 'AH BT Bakım', rows: sheetRows(OPEX_ROWS, 'AH') },
      { name: 'KUH BT Bakım', rows: sheetRows(OPEX_ROWS, 'KUH') },
    ],
  });
  const capex = await buildBudgetBook({
    kind: 'capex',
    sheets: [
      { name: 'AH Donanım', rows: capexSheetRows(CAPEX_ROWS, 'AH', 'Donanım') },
      { name: 'KUH Yazılım', rows: capexSheetRows(CAPEX_ROWS, 'KUH', 'Yazılım') },
    ],
  });
  cached = { opex: join(dir, 'OPEX 2027_v1.xlsx'), capex: join(dir, 'CAPEX 2027.xlsx') };
  writeFileSync(cached.opex, opex);
  writeFileSync(cached.capex, capex);
  const d = dir;
  process.on('exit', () => { try { rmSync(d, { recursive: true, force: true }); } catch { /* geçici klasör */ } });
  return cached;
}

// ---------------------------------------------------------------- kurulum

export type HospitalIds = Record<'AH' | 'KUH', string>;
export const HOSPITAL_NAMES = { AH: 'Ana Hastane', KUH: 'Kuzey Üniversite' } as const;

/** Sayfa uygulama adresindeyken iki sentetik hastane ekler (tohum her testten önce sıfırlanır). */
export async function addHospitals(page: Page): Promise<HospitalIds> {
  await page.goto('/butce');
  const out: Partial<HospitalIds> = {};
  for (const code of ['AH', 'KUH'] as const) {
    const r = await api<{ id: string }>(page, 'POST', '/api/hospitals', { code, name: HOSPITAL_NAMES[code], isDistributor: false, sortOrder: 50 });
    expect(r.status, `hastane ${code}`).toBe(201);
    out[code] = r.body.id;
  }
  return out as HospitalIds;
}

// ---------------------------------------------------------------- yükleme sihirbazı

const card = (page: Page) => page.getByRole('group', { name: 'Önizleme sorusu' });
const status = (page: Page) => page.locator('#budget-q-status');

/** Önizlemedeki bütün soruları cevaplar (hastane: öneki hastaneye; fark: karara göre). Soru yoksa hemen döner. */
export async function answerQuestions(page: Page, info: TestInfo, o: { hospitals: HospitalIds; decisions?: Decisions }): Promise<number> {
  await expect(page.getByRole('heading', { name: 'Önizleme özeti' })).toBeVisible();
  let answered = 0;
  for (let guard = 0; guard < 40; guard++) {
    if ((await status(page).count()) === 0) return answered;
    const text = (await status(page).textContent()) ?? '';
    if (!/soru cevap bekliyor/.test(text)) return answered;
    await expect(card(page)).toBeVisible();
    const body = await card(page).innerText();
    // Cevap istekleri: sayaç değişmeyebilir (bir cevap yeni soru açabilir); bitiş isteğin yanıtı ve "kaydediliyor"un kalkmasıdır
    const sent = () => page.waitForResponse((r) => /\/answers$/.test(r.url()) && r.request().method() === 'POST');
    let done: Promise<unknown>;
    if (body.includes('Bu sayfa öneki hangi hastane?')) {
      const prefix = (['KUH', 'AH'] as const).find((p) => body.includes(`"${p}"`));
      if (!prefix) throw new Error(`bilinmeyen sayfa öneki: ${body}`);
      done = sent();
      await card(page).getByLabel('Hastane', { exact: true }).selectOption(o.hospitals[prefix]);
    } else if (body.includes('Hesaplanan tutar Excel TL tutarından farklı')) {
      const row = OPEX_ROWS.find((r) => body.includes(r.name));
      if (!row) throw new Error(`bilinmeyen kalem: ${body}`);
      const d = decisionOf(row, o.decisions ?? {});
      if (typeof d === 'string') {
        done = sent();
        await card(page).getByRole('radio', { name: d === 'computed' ? 'Hesaplananı al' : 'Excel TL tutarını al' }).click(); // kontrollü radyo: sunucu yanıtına kadar işaretlenmez (check() beklerdi)
      } else {
        await card(page).getByRole('radio', { name: 'Elle tutar gir' }).check();
        await card(page).getByLabel('Yıllık tutar (seçilen para biriminde)').fill(d.manual);
        done = sent();
        await press(page, info, card(page).getByRole('button', { name: 'Elle tutarı uygula' }));
      }
    } else {
      throw new Error(`beklenmeyen soru: ${body}`);
    }
    await done;
    await expect(page.getByText('Cevap kaydediliyor…')).toHaveCount(0);
    answered++;
  }
  throw new Error('sorular bitmedi');
}

export const previewTotal = async (page: Page): Promise<number> =>
  parseMoney(await page.locator('.budget-fact', { has: page.getByText('Toplam (kararlar uygulanmış)') }).locator('dd').innerText());

/** Dosyayı türün kartındaki girişe verir (önizleme açılır). */
export async function chooseFile(page: Page, kind: 'OPEX' | 'CAPEX', file: string): Promise<void> {
  await page.getByLabel(`${kind} Excel dosyası (.xlsx)`).setInputFiles(file);
  await expect(page.getByRole('heading', { name: 'Önizleme özeti' })).toBeVisible();
}

export async function commit(page: Page, info: TestInfo): Promise<void> {
  const b = page.getByRole('button', { name: 'Onayla ve yeni sürüm oluştur' });
  await expect(b).toBeEnabled();
  await press(page, info, b);
  await expect(page.getByText('Yeni sürüm oluşturuldu')).toBeVisible();
}

/** Yükleme sekmesinde dosyayı yükler, soruları cevaplar, onaylar; önizleme toplamını döner. */
export async function upload(page: Page, info: TestInfo, kind: 'OPEX' | 'CAPEX', ids: HospitalIds, decisions: Decisions = {}): Promise<number> {
  const files = await budgetFiles();
  await page.goto(`/butce?sekme=yukleme`);
  await chooseFile(page, kind, kind === 'OPEX' ? files.opex : files.capex);
  await answerQuestions(page, info, { hospitals: ids, decisions });
  const total = await previewTotal(page);
  await commit(page, info);
  return total;
}

/** Kalem kimlikleri (ad → kimlik), oturumun kendi API'siyle. */
export async function itemIds(page: Page): Promise<Record<string, string>> {
  const r = await api<{ items: { id: string; name: string }[] }>(page, 'GET', `/api/budget/${YEAR}`);
  expect(r.status).toBe(200);
  return Object.fromEntries(r.body.items.map((i) => [i.name, i.id]));
}

/**
 * Aynı sayfayı verilen rolle yeniden oturum açtırır (veriyi yönetici kurar, sonra kullanıcı bakar). Çerezler silinir, sonra
 * sayfanın kendi istek bağlamıyla dev-login yapılır (çerez bu bağlama yazılır). `authFile` test içinde çağrılmaz: o sırada
 * istek bağlamı testin yönetici oturumunu devralır ve CSRF reddi alır.
 */
export async function switchRole(page: Page, role: Role): Promise<void> {
  await page.context().clearCookies();
  const res = await page.request.post('/api/auth/dev-login', { data: { email: USERS[role].email }, headers: { origin: BASE } });
  expect(res.ok(), `dev-login ${role}`).toBe(true);
}

/** Kalem satırı (OPEX/CAPEX tablosu): satır başlığı kalem adıdır (yöneticide ilk hücre onay kutusu olduğundan satır adı ondan başlar). */
export const itemRow = (page: Page, name: string): Locator =>
  page.locator('tr.budget-row', { has: page.getByRole('rowheader', { name, exact: true }) });
