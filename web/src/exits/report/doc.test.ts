import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/tr.ts';
import { buildReportDoc, DOC_KEYS } from './doc.ts';
import type { ExitReport, ReportPerson } from './model.ts';

const person = (id: string, over: Partial<ReportPerson> = {}): ReportPerson => ({
  id, name: `Ad ${id}`, initials: 'AS', title: 'Uzman', unit: 'Muhasebe', hospital: 'Kadro: Merkez', hasPhoto: false,
  annual: '₺1.000,00', service: 'Hizmet: 3 yıl 2 ay',
  rights: [{ label: 'Kıdem', value: '₺10,00', total: false }, { label: 'Toplam ödeme', value: '₺30,00', total: true }],
  missingReason: null, note: null, scenarios: ['Şubat Planı'], ...over,
});
const report: ExitReport = {
  title: 'Çıkış planı · karar raporu',
  scope: 'Bütün taslaklar · 2 senaryo',
  meta: [{ label: 'Hazırlayan', value: 'Ayşe Yılmaz' }],
  confidential: 'Gizli · yalnız yönetim için',
  kpis: [
    { label: 'Çıkışı planlanan', value: '3 kişi', note: null },
    { label: 'Yıllık tasarruf (12 ay)', value: '₺9,00', note: null },
    { label: 'Ödenecek toplam', value: '₺8,00', note: 'Hakları hesaplanan 1 / 3 kişi üzerinden' },
    { label: 'İlk yıl net fayda', value: '₺1,00', note: 'Hakları hesaplanan 1 / 3 kişi üzerinden' },
    { label: 'Geri dönüş', value: '2 ay', note: 'Hakları hesaplanan 1 / 3 kişi üzerinden' },
  ],
  sentence: 'Hakları hesaplanan 1 kişinin çıkışı için ₺8,00 ödenir.',
  warnings: ['2 kişi hesaplanamadı.'],
  tables: [
    { title: 'Kadro hastanesine göre', columns: [{ label: 'Hastane', numeric: false }, { label: 'Kişi', numeric: true }], rows: [['Merkez', '2'], ['Kuzey', '1']], total: ['Toplam', '3'] },
    { title: 'Senaryoya göre', columns: [{ label: 'Senaryo', numeric: false }, { label: 'Kişi', numeric: true }], rows: [['Şubat Planı', '3']], total: null },
  ],
  groups: [{ department: 'Finans', summary: '3 kişi · ₺9,00', people: [person('p1', { hasPhoto: true }), person('p2', { hasPhoto: true }), person('p3', { rights: [], service: null, missingReason: 'giriş tarihi yok' })] }],
  rules: ['Kıdem kuralı', 'İhbar kuralı'],
  note: 'Tutarlar brüttür.',
  missing: ['Ad p3: giriş tarihi yok'],
  rowCount: 3,
};
const PHOTO = 'data:image/jpeg;base64,/9j/AAA=';

/** Belge ağacındaki bütün düğümler (içerik dizileri, stack, columns, table.body hücreleri). */
function nodes(c: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(c)) { for (const x of c) nodes(x, out); return out; }
  if (c && typeof c === 'object') {
    const o = c as Record<string, unknown>;
    out.push(o);
    for (const k of ['stack', 'columns', 'ul', 'ol']) if (k in o) nodes(o[k], out);
    if ('text' in o && Array.isArray(o.text)) nodes(o.text, out);
    if (o.table && typeof o.table === 'object') nodes((o.table as { body: unknown }).body, out);
  }
  return out;
}
const texts = (c: unknown) => nodes(c).flatMap((n) => (typeof n.text === 'string' ? [n.text] : []));
const doc = (photos = new Map<string, string>()) => buildReportDoc(report, photos) as TDocumentDefinitions & { header: (p: number, n: number) => Content; footer: (p: number, n: number) => Content };

describe('buildReportDoc', () => {
  it('A4 dikey, kenar 51 pt, varsayılan yazı tipi Archivo, sıkıştırma açık', () => {
    const d = doc();
    expect(d.pageSize).toBe('A4');
    expect(d.pageOrientation).toBe('portrait');
    expect(d.pageMargins).toEqual([51, 72, 51, 60]);
    expect(d.defaultStyle).toMatchObject({ font: 'Archivo' });
    expect(d.compress).not.toBe(false);
    expect(d.info).toMatchObject({ title: report.title });
  });

  it('her tablo headerRows 1, sütun sayısı başlıkla aynı; toplam satırı kalın', () => {
    const tables = nodes(doc().content).filter((n) => n.table).map((n) => n.table as { headerRows?: number; body: unknown[][]; widths?: unknown[] });
    const data = tables.filter((tb) => tb.headerRows === 1);
    expect(data).toHaveLength(2);
    for (const tb of data) {
      const cols = tb.body[0]!.length;
      expect(tb.body.every((r) => r.length === cols)).toBe(true);
      expect(tb.widths).toHaveLength(cols);
    }
    const last = data[0]!.body.at(-1)!;
    expect(last.every((c) => (c as { bold?: boolean }).bold === true)).toBe(true);
    expect(data[1]!.body).toHaveLength(2); // başlık + 1 satır, toplam yok
  });

  it('alt bilgi "Sayfa 2 / 5"; üst bilgi ilk sayfada boş, sonrakilerde başlık ve "Gizli"', () => {
    const d = doc();
    expect(JSON.stringify(d.footer(2, 5))).toContain(t('exits.report.page', { n: 2, total: 5 }));
    expect(t('exits.report.page', { n: 2, total: 5 })).toBe('Sayfa 2 / 5');
    expect(texts(d.header(1, 5))).toEqual([]);
    const h2 = JSON.stringify(d.header(2, 5));
    expect(h2).toContain(report.title);
    expect(h2).toContain(report.confidential);
  });

  it('fotoğrafı olan kişide gömülü görsel; olmayanda ya da yüklenemeyende baş harf rozeti', () => {
    const d = doc(new Map([['p1', PHOTO]]));
    const images = nodes(d.content).filter((n) => typeof n.image === 'string');
    expect(images.map((n) => n.image)).toEqual([PHOTO]);
    // p2 fotoğraflı ama yüklenemedi, p3 fotoğrafsız: iki rozet (baş harf metni)
    expect(texts(d.content).filter((x) => x === 'AS')).toHaveLength(2);
  });

  it('iki kartlık satırlar bölünmez (3 kişi → 2 satır); hesaplanamayanda neden yazar', () => {
    const d = doc();
    const rows = nodes(d.content).filter((n) => n.unbreakable === true);
    expect(rows).toHaveLength(2);
    expect(texts(d.content)).toContain('giriş tarihi yok');
  });

  it('belgedeki her metin rapordan ya da sözlükteki bölüm başlıklarından gelir (sabit metin yok)', () => {
    const allowed = new Set<string>();
    const walk = (v: unknown) => {
      if (typeof v === 'string') allowed.add(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(report);
    for (const k of DOC_KEYS) allowed.add(t(k));
    const d = doc(new Map([['p1', PHOTO]]));
    const stray = [...texts(d.content), ...texts(d.header(2, 3)), ...texts(d.footer(2, 3))]
      .filter((x) => x.trim() !== '' && !allowed.has(x) && x !== t('exits.report.page', { n: 2, total: 3 }));
    expect(stray).toEqual([]);
  });

  it('bölümler yeni sayfada başlar: tablolar, kişiler, kurallar', () => {
    const breaks = nodes(doc().content).filter((n) => n.pageBreak === 'before').map((n) => n.text);
    expect(breaks).toEqual([t('exits.report.section.tables'), t('exits.report.section.people'), t('exits.report.section.rules')]);
  });

  it('özet tablolar yatay sayfada (10 sütunlu maliyet–fayda tablosu dikey A4\'e sığmaz), kişiler yeniden dikey', () => {
    const heads = nodes(doc().content).filter((n) => n.pageBreak === 'before');
    expect(heads.map((n) => [n.text, n.pageOrientation])).toEqual([
      [t('exits.report.section.tables'), 'landscape'],
      [t('exits.report.section.people'), 'portrait'],
      [t('exits.report.section.rules'), 'portrait'],
    ]);
  });
});
