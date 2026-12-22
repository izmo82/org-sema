// Çıkışlar PDF karar raporunun pdfmake belge tanımı (2026-12-22). Saf: ExitReport (model.ts) + gömülü fotoğraflar →
// TDocumentDefinitions. Biçimlendirme modelde yapılır; burada yalnız düzen ve sözlükteki bölüm/etiket başlıkları.
// A4 dikey; kapak + yönetici özeti, özet tablolar (yatay sayfa: 10 sütunlu maliyet–fayda tablosu dikeye sığmaz),
// kişiler (iki sütun kart), kurallar ve notlar. Renkler
// web/src/styles/tokens.css'ten (mürekkep, çizgi, bordo).
import type { Content, ContentTable, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { t, type TrKey } from '../../i18n/tr.ts';
import type { ExitReport, ReportKpi, ReportPerson, ReportTable } from './model.ts';

const INK = '#17181c';
const INK2 = '#474b54';
const INK3 = '#646973';
const LINE = '#d9dce1';
const BORDO = '#7b1e34';
const TINT = '#f7ecef';
const MARGIN_X = 51; // 18 mm
const AVATAR = 44;

/** Belgede rapor dışından gelen bütün metinlerin sözlük anahtarları (test: sabit metin yok). */
export const DOC_KEYS = [
  'exits.report.section.summary',
  'exits.report.section.tables',
  'exits.report.section.people',
  'exits.report.section.rules',
  'exits.cardAnnual',
  'exits.card.rights',
  'exits.pay.missingTitle',
] as const satisfies readonly TrKey[];

const thinLines = {
  hLineWidth: (i: number, node: ContentTable) => (i === 0 ? 0 : i === 1 ? 0.8 : i === node.table.body.length ? 0.8 : 0.4),
  vLineWidth: () => 0,
  hLineColor: (i: number) => (i === 1 ? INK3 : LINE),
  paddingLeft: (i: number) => (i === 0 ? 0 : 5),
  paddingRight: (i: number, node: ContentTable) => (i === (node.table.widths?.length ?? 1) - 1 ? 0 : 5),
  paddingTop: () => 3.5,
  paddingBottom: () => 3.5,
};

function kpiCard(k: ReportKpi, big: boolean): Content {
  const stack: Content[] = [
    { text: k.label, font: 'ArchivoSemi', fontSize: 8.5, color: INK2 },
    { text: k.value, bold: true, fontSize: big ? 20 : 16, color: INK, margin: [0, 3, 0, 0] },
  ];
  if (k.note) stack.push({ text: k.note, fontSize: 7.5, color: INK3, margin: [0, 3, 0, 0] });
  return {
    table: { widths: ['*'], body: [[{ stack, fillColor: TINT, margin: [10, 9, 10, 10] }]] },
    layout: 'noBorders',
  };
}

function dataTable(tb: ReportTable): Content[] {
  const wide = tb.columns.length > 6;
  const fontSize = wide ? 8 : 8.5; // özet tablolar yatay sayfada: 10 sütun 8 pt'ta kenar boşluğuna sığar
  const cell = (text: string, i: number, extra: Record<string, unknown> = {}): TableCell =>
    ({ text, fontSize, alignment: tb.columns[i]!.numeric ? 'right' : 'left', ...extra }) as TableCell;
  const body: TableCell[][] = [
    tb.columns.map((c, i) => cell(c.label, i, { font: 'ArchivoSemi', color: INK2 })),
    ...tb.rows.map((r) => r.map((v, i) => cell(v, i))),
  ];
  if (tb.total) body.push(tb.total.map((v, i) => cell(v, i, { bold: true })));
  return [
    { text: tb.title, style: 'h2' },
    {
      table: { headerRows: 1, dontBreakRows: true, widths: tb.columns.map((_, i) => (i === 0 ? '*' : 'auto')), body },
      layout: thinLines,
      margin: [0, 0, 0, 6],
    },
  ];
}

function avatar(p: ReportPerson, photo: string | undefined): Content {
  if (photo) return { image: photo, width: AVATAR, height: AVATAR };
  return {
    stack: [
      { canvas: [{ type: 'ellipse', x: AVATAR / 2, y: AVATAR / 2, r1: AVATAR / 2, r2: AVATAR / 2, color: TINT }] },
      { text: p.initials, bold: true, fontSize: 14, color: BORDO, alignment: 'center', relativePosition: { x: 0, y: -AVATAR / 2 - 9 } },
    ],
  };
}

function personCard(p: ReportPerson, photo: string | undefined): Content {
  const info: Content[] = [{ text: p.name, bold: true, fontSize: 11 }];
  if (p.title) info.push({ text: p.title, color: INK2, fontSize: 8.5 });
  info.push({ text: p.unit, color: INK3, fontSize: 8 });
  if (p.hospital) info.push({ text: p.hospital, color: INK3, fontSize: 8 });
  if (p.scenarios.length) {
    info.push({ text: p.scenarios.flatMap((s, i) => (i ? [', ', { text: s }] : [{ text: s }])), color: BORDO, fontSize: 7.5, margin: [0, 2, 0, 0] });
  }

  const row = (label: string, value: string, total = false): Content => ({
    columns: [
      { text: label, fontSize: 8.5, color: total ? INK : INK2, bold: total },
      { text: value, fontSize: 8.5, alignment: 'right', width: 'auto', bold: total },
    ],
    margin: [0, total ? 3 : 1.5, 0, 0],
  });
  const money: Content[] = [row(t('exits.cardAnnual'), p.annual)];
  if (p.rights.length) {
    money.push({ canvas: [{ type: 'line', x1: 0, y1: 4, x2: 210, y2: 4, lineWidth: 0.4, lineColor: LINE }] });
    const head: Content[] = [{ text: t('exits.card.rights'), font: 'ArchivoSemi', fontSize: 7.5, color: INK3, margin: [0, 4, 0, 0] }];
    if (p.service) head.push({ text: p.service, fontSize: 7.5, color: INK3 });
    money.push(...head, ...p.rights.map((r) => row(r.label, r.value, r.total)));
  }
  if (p.missingReason) money.push({ text: p.missingReason, fontSize: 8, color: BORDO, margin: [0, 4, 0, 0] });
  if (p.note) money.push({ text: p.note, fontSize: 7.5, color: INK3, margin: [0, 3, 0, 0] });

  return {
    table: {
      widths: ['*'],
      body: [[{
        stack: [
          { columns: [{ width: AVATAR, stack: [avatar(p, photo)] }, { width: '*', stack: info }], columnGap: 10 },
          { stack: money, margin: [0, 8, 0, 0] },
        ],
        margin: [10, 10, 10, 10],
      }]],
    },
    layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => LINE, vLineColor: () => LINE },
  };
}

export function buildReportDoc(report: ExitReport, photos: ReadonlyMap<string, string>): TDocumentDefinitions {
  const prepared = report.meta.find((m) => m.label === t('exits.report.meta.prepared'))?.value ?? '';
  const [k0, k1, ...rest] = report.kpis;

  const cover: Content[] = [
    { text: report.confidential, color: BORDO, font: 'ArchivoSemi', fontSize: 8.5, margin: [0, 0, 0, 18] },
    { text: report.title, bold: true, fontSize: 26, color: INK },
    { text: report.scope, fontSize: 13, color: INK2, margin: [0, 4, 0, 14] },
    {
      table: { widths: ['auto', '*'], body: report.meta.map((m) => [{ text: m.label, color: INK3, fontSize: 8.5 }, { text: m.value, fontSize: 8.5 }]) },
      layout: { ...thinLines, hLineWidth: () => 0, paddingTop: () => 1.5, paddingBottom: () => 1.5, paddingLeft: (i: number) => (i === 0 ? 0 : 12) },
    },
    { text: t('exits.report.section.summary'), style: 'h1', margin: [0, 26, 0, 10] },
    { columns: [k0, k1].filter((k): k is ReportKpi => Boolean(k)).map((k) => kpiCard(k, true)), columnGap: 10 },
    { columns: rest.map((k) => kpiCard(k, false)), columnGap: 10, margin: [0, 10, 0, 0] },
    { text: report.sentence, fontSize: 12.5, lineHeight: 1.3, margin: [0, 16, 0, 0] },
  ];
  if (report.warnings.length) {
    cover.push({
      table: { widths: ['*'], body: [[{ stack: report.warnings.map((w) => ({ text: w, fontSize: 8.5, color: INK2, margin: [0, 1, 0, 1] })), margin: [10, 6, 8, 6] }]] },
      layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 ? 2 : 0), vLineColor: () => BORDO },
      margin: [0, 14, 0, 0],
    });
  }

  const tables: Content[] = [
    { text: t('exits.report.section.tables'), style: 'h1', pageBreak: 'before', pageOrientation: 'landscape' },
    ...report.tables.flatMap(dataTable),
  ];

  const people: Content[] = [{ text: t('exits.report.section.people'), style: 'h1', pageBreak: 'before', pageOrientation: 'portrait' }];
  for (const g of report.groups) {
    people.push({ text: g.department, style: 'h2' }, { text: g.summary, fontSize: 8.5, color: INK3, margin: [0, -4, 0, 8] });
    for (let i = 0; i < g.people.length; i += 2) {
      const a = g.people[i]!;
      const b = g.people[i + 1];
      people.push({
        stack: [{ columns: [personCard(a, photos.get(a.id)), b ? personCard(b, photos.get(b.id)) : { text: '' }], columnGap: 12 }],
        unbreakable: true,
        margin: [0, 0, 0, 10],
      });
    }
  }

  const rules: Content[] = [{ text: t('exits.report.section.rules'), style: 'h1', pageBreak: 'before', pageOrientation: 'portrait' }];
  if (report.rules.length) rules.push({ ul: report.rules.map((r) => ({ text: r, margin: [0, 0, 0, 4] })), fontSize: 9, color: INK2 });
  rules.push({ text: report.note, fontSize: 8.5, color: INK3, lineHeight: 1.3, margin: [0, 10, 0, 0] });
  if (report.missing.length) {
    rules.push({ text: t('exits.pay.missingTitle'), style: 'h2' }, { ul: report.missing.map((m) => ({ text: m })), fontSize: 9, color: INK2 });
  }

  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [MARGIN_X, 72, MARGIN_X, 60],
    info: { title: report.title, subject: report.scope },
    defaultStyle: { font: 'Archivo', fontSize: 9.5, color: INK, lineHeight: 1.15 },
    styles: {
      h1: { fontSize: 16, bold: true, color: INK, margin: [0, 0, 0, 10] },
      h2: { font: 'ArchivoSemi', fontSize: 11.5, color: INK, margin: [0, 14, 0, 6] },
    },
    header: (page: number) => (page === 1 ? [] : {
      columns: [
        { text: report.title, font: 'ArchivoSemi', width: 'auto' },
        { text: report.scope, margin: [10, 0, 0, 0] },
        { text: report.confidential, color: BORDO, alignment: 'right', width: 'auto' },
      ],
      fontSize: 8,
      color: INK3,
      margin: [MARGIN_X, 30, MARGIN_X, 0],
    }),
    footer: (page: number, total: number) => ({
      columns: [
        { text: prepared },
        { text: t('exits.report.page', { n: page, total }), alignment: 'right' },
      ],
      fontSize: 8,
      color: INK3,
      margin: [MARGIN_X, 24, MARGIN_X, 0],
    }),
    content: [...cover, ...tables, ...people, ...rules],
  };
}
