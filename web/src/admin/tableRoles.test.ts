// Task 15a tur 2 F3: kullanıcı ve denetim tablolarında açık ARIA rolleri (telefonda yığılmış satırlarda CSS display
// tablo anlamını düşürse de rol açıkça yazılı). Sıralama düğmeleri kalır, aria-sort sütun başlığında.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuditTable } from '../pages/admin/AuditPage.tsx';
import { UsersTable, type UserRow } from '../pages/admin/UsersPage.tsx';
import type { AuditItem } from './auditModel.ts';

const user = (id: string, displayName: string, email: string): UserRow => ({
  id, email, displayName, role: 'user', active: true, pending: false, createdAt: '2026-01-01T00:00:00Z', lastLoginAt: null,
});

/** Açılış etiketlerini sırayla döndürür: [etiket, öznitelikler]. */
const tags = (html: string) => [...html.matchAll(/<(table|thead|tbody|tr|th|td)(\s[^>]*)?>/g)].map((m) => [m[1] ?? '', m[2] ?? ''] as const);
const role = (attrs: string) => /\brole="([^"]+)"/.exec(attrs)?.[1];
const EXPECTED: Record<string, string> = { table: 'table', thead: 'rowgroup', tbody: 'rowgroup', tr: 'row', td: 'cell' };

function expectRoles(html: string, rowheaders: number) {
  let headers = 0;
  let rowh = 0;
  for (const [tag, attrs] of tags(html)) {
    if (tag === 'th') {
      const r = role(attrs);
      expect(r === 'columnheader' || r === 'rowheader').toBe(true);
      if (r === 'columnheader') { headers++; expect(attrs).toContain('scope="col"'); }
      else { rowh++; expect(attrs).toContain('scope="row"'); }
    } else {
      expect(role(attrs), `${tag}${attrs}`).toBe(EXPECTED[tag]);
    }
  }
  expect(rowh).toBe(rowheaders);
  return headers;
}

describe('Kullanıcı tablosu: açık ARIA rolleri', () => {
  const rows = [user('1', 'Ayşe Yılmaz', 'ayse@ornek.local'), user('2', 'Can Demir', 'can@ornek.local')];
  const html = renderToStaticMarkup(createElement(UsersTable, {
    rows, sort: { key: 'name', dir: 'asc' }, onSort: () => {}, meId: '1', menuFor: () => [],
  }));
  it('table/rowgroup/row/columnheader/rowheader/cell; ad hücresi satır başlığı', () => {
    // 7 sütun başlığı: departman yetkisiyle (2026-12-11) "Departmanlar" sütunu eklendi (önceki 6 sütun aynen duruyor).
    expect(expectRoles(html, 2)).toBe(7);
  });
  it('sıralama düğmeleri kalır, aria-sort sütun başlığında (columnheader)', () => {
    const ths = [...html.matchAll(/<th(\s[^>]*)>(.*?)<\/th>/g)].map((m) => ({ attrs: m[1] ?? '', body: m[2] ?? '' })).filter((m) => m.attrs.includes('role="columnheader"'));
    const sorted = ths.filter((m) => m.attrs.includes('aria-sort='));
    expect(sorted).toHaveLength(5);
    for (const m of sorted) expect(m.body).toMatch(/^<button type="button" class="sort-button">/);
    expect(sorted.filter((m) => m.attrs.includes('aria-sort="ascending"'))).toHaveLength(1);
    expect(sorted.filter((m) => m.attrs.includes('aria-sort="none"'))).toHaveLength(4);
    // aria-sort yalnız sütun başlığında
    expect([...html.matchAll(/<(td|tr|table|tbody|thead)[^>]*aria-sort/g)]).toHaveLength(0);
  });
});

describe('Denetim tablosu: açık ARIA rolleri', () => {
  const item: AuditItem = {
    id: 1, at: '2026-12-07T09:00:00Z', actorId: 'u1', actorEmail: 'ayse@ornek.local', actorName: 'Ayşe Yılmaz',
    action: 'user.create', resourceType: 'user', resourceId: 'u2', detail: { email: 'can@ornek.local' },
  };
  const html = renderToStaticMarkup(createElement(AuditTable, { items: [item, { ...item, id: 2, actorId: null, actorEmail: null, actorName: null }] }));
  it('table/rowgroup/row/columnheader/cell; dört sütun başlığı', () => {
    expect(expectRoles(html, 0)).toBe(4);
  });
  it('kişi hücresinde ad ve e-posta ikisi de var', () => {
    expect(html).toContain('audit-table__name');
    expect(html).toContain('audit-table__email');
  });
});

describe('İçe aktarma hata tablosu: açık ARIA rolleri (Task 15b, telefonda yığılmış satır)', async () => {
  const { ImportErrorTable } = await import('../pages/admin/ImportPage.tsx');
  const html = renderToStaticMarkup(createElement(ImportErrorTable, {
    errors: [
      { sheet: 'Personel', row: 2, column: 'Ad', code: 'required', message: '"Ad" boş olamaz' },
      { sheet: 'Efor', row: 3, column: '', code: 'x', message: 'Toplam %90' },
    ],
  }));
  it('table/rowgroup/row/columnheader/cell; dört sütun başlığı', () => {
    expect(expectRoles(html, 0)).toBe(4);
  });
  it('satır numarası telefonda da etiketli ("Satır 2"), sorun hücresi ayrı', () => {
    expect(html).toContain('<span class="import-error-table__label">Satır </span>2');
    expect(html).toContain('import-error-table__msg');
  });
});
