// Sayı, para, yüzde ve tarih biçimleme (tr-TR). Para her yerde kuruş tamsayı; efor baz puan (10000 = %100).
// Geçersiz girdide değer sızdırmadan tire döner (değer hata iletisine ya da günlüğe yazılmaz).
import { t } from './i18n/tr.ts';

const EMPTY = '—';
const NBSP = ' ';

const moneyFmt = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
// Karşılaştırma/kırılım/onay tablolarında tam lira (tasarım kararı D1); yine zorunlu Intl tr-TR TRY biçimlendirici.
const wholeFmt = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const compactFmt = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
const countFmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const pctFmt = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 2 });
const rdPctFmt = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 1 });
const fteFmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
const dateTimeFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** 'YYYY-MM-DD' (ya da tam ISO) → takvim günü; saat dilimi kayması yok. */
function parseDay(iso: string): { y: number; m: number; d: number } | null {
  const mt = ISO_DATE.exec(iso);
  if (!mt) return null;
  const y = Number(mt[1]);
  const m = Number(mt[2]);
  const d = Number(mt[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

export const fmt = {
  /** Kişi/kayıt sayısı: 1234 → "1.234" (tr-TR basamak ayırıcı). */
  count(n: number): string {
    if (!Number.isSafeInteger(n)) return EMPTY;
    return countFmt.format(n);
  },
  /** 1_227_500 → "₺12.275,00" */
  money(kurus: number): string {
    if (!Number.isSafeInteger(kurus)) return EMPTY;
    return moneyFmt.format(kurus / 100);
  },
  /** Tablolarda tam lira: 1_227_500 → "₺12.275" (kuruş yarım yukarı yuvarlanır; tam tutar title'da fmt.money). */
  moneyWhole(kurus: number): string {
    if (!Number.isSafeInteger(kurus)) return EMPTY;
    return wholeFmt.format(kurus / 100);
  },
  /** 14_748_052 → "147,5 B ₺"; 147_480_000 → "1,5 Mn ₺" (bölünmez boşluklarla). */
  moneyCompact(kurus: number): string {
    if (!Number.isSafeInteger(kurus)) return EMPTY;
    return `${compactFmt.format(kurus / 100)}${NBSP}₺`;
  },
  /** 3334 → "%33,34" */
  pct(bp: number): string {
    if (!Number.isSafeInteger(bp)) return EMPTY;
    return pctFmt.format(bp / 10000);
  },
  /** '2019-03-01' → "1 Mart 2019" */
  date(iso: string): string {
    const p = parseDay(iso);
    return p ? dateFmt.format(new Date(Date.UTC(p.y, p.m - 1, p.d))) : EMPTY;
  },
  /** Tam ISO an → "11 Aralık 2026 14:30" (İstanbul saati). */
  dateTime(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? EMPTY : dateTimeFmt.format(d);
  },
  /** Kıdem: ('2019-03-01', 2026-12-07) → "7 yıl 9 ay". Ay, başlangıç gününe gelince dolar. */
  tenure(iso: string, now: Date = new Date()): string {
    const p = parseDay(iso);
    if (!p || Number.isNaN(now.getTime())) return EMPTY;
    const ny = now.getUTCFullYear();
    const nm = now.getUTCMonth() + 1;
    const nd = now.getUTCDate();
    let months = (ny - p.y) * 12 + (nm - p.m);
    if (nd < p.d) months -= 1;
    const started = ny > p.y || (ny === p.y && (nm > p.m || (nm === p.m && nd >= p.d)));
    if (!started) return t('fmt.tenureNotStarted');
    if (months <= 0) return t('fmt.tenureUnderMonth');
    const y = Math.floor(months / 12);
    const m = months % 12;
    if (y === 0) return t('fmt.months', { n: m });
    if (m === 0) return t('fmt.years', { n: y });
    return t('fmt.yearsMonths', { y, m });
  },
};

/** ARGE süresi payı (bp, en çok bir ondalık girilir): 4000 → "%40", 1250 → "%12,5". */
export function rdPct(bp: number): string {
  if (!Number.isSafeInteger(bp)) return EMPTY;
  return rdPctFmt.format(bp / 10000);
}

/** ARGE kişi-yıl (tam zamanlı eşdeğer): bp toplamı / 10000, en çok iki ondalık. 6500 → "0,65", 12000 → "1,2". */
export function fte(bp: number): string {
  if (!Number.isSafeInteger(bp)) return EMPTY;
  return fteFmt.format(bp / 10000);
}

const MONEY_INPUT = /^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/;

/**
 * Türkçe tutar girişi → kuruş tamsayı. Binlik ayırıcı nokta (ya da boşluk), ondalık virgül, en çok 2 kuruş hanesi;
 * baştaki ₺ yok sayılır. Negatif, biçimsiz ya da güvenli tamsayıyı aşan girişte null (değer hiçbir yere yazılmaz).
 *   "12.345,67" → 1234567 · "12345" → 1234500 · "12,5" → 1250
 */
export function parseMoneyTR(input: string): number | null {
  const s = input.trim().replace(/^₺\s*/, '').replace(/[\s  ]+/g, '.');
  const m = MONEY_INPUT.exec(s);
  if (!m) return null;
  const whole = m[1]!.replace(/\./g, '').replace(/^0+(?=\d)/, '');
  if (whole.length > 15) return null;
  const frac = (m[2] ?? '').padEnd(2, '0');
  const kurus = Number(whole) * 100 + Number(frac);
  return Number.isSafeInteger(kurus) ? kurus : null;
}

const PCT_INPUT = /^([+-]?)(\d{1,3})(?:,(\d{1,2}))?$/;

/**
 * Senaryo ücret artışı girişi (Türkçe): "12,5" → 12.5, "%25" → 25, "−3" → -3. Aralık −100 … 999,99, en çok iki ondalık
 * (sunucu kuralıyla aynı). Geçersizse null.
 */
export function parsePercentTR(input: string): number | null {
  const s = input.trim().replace(/^%\s*/, '').replace(/\s*%$/, '').replace(/^−/, '-');
  const m = PCT_INPUT.exec(s);
  if (!m) return null;
  const hundredths = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || '0');
  const v = (m[1] === '-' ? -hundredths : hundredths) / 100;
  if (v < -100 || v > 999.99) return null;
  return v === 0 ? 0 : v;
}

/** Yüzde değeri giriş kutusu biçiminde: 12.5 → "12,5", -3 → "−3". */
export function formatPercentTR(v: number): string {
  const abs = String(Math.round(Math.abs(v) * 100) / 100).replace('.', ',');
  return v < 0 ? `−${abs}` : abs;
}

const DAY_INPUT = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/;
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Türkçe tarih alanı (gg.aa.yyyy) → ISO gün 'YYYY-MM-DD'. Nokta, eğik çizgi ya da tire ayırıcı; tek haneli gün/ay olur.
 * Takvimde olmayan gün, iki haneli yıl ya da eksik girişte null. "15.01.2027" → "2027-01-15"
 */
export function parseDayTR(input: string): string | null {
  const m = DAY_INPUT.exec(input.trim());
  if (!m) return null;
  const iso = `${m[3]}-${pad2(Number(m[2]))}-${pad2(Number(m[1]))}`;
  return parseDay(iso) ? iso : null;
}

/** ISO gün → tarih alanı yazımı: "2027-01-15" → "15.01.2027"; geçersizde boş. */
export function dayInputTR(iso: string): string {
  const p = parseDay(iso);
  return p ? `${pad2(p.d)}.${pad2(p.m)}.${p.y}` : '';
}
