// Task 17 fix round 3 Z13: onay iletişim kutusundaki öngörü satırının etiketi tutarın içerdiğini söyler. Artış ve
// parametre yılı ikisi birden canlıdan farklıyken tutar ikisini de içerir; etiket yalnız artışı söylüyordu. Etiket ve
// açıklama gerçek bileşenden (sunucu tarafı çizim) okunur; tutar test çıktısına yazılmaz (yalnız etiket metni kıyaslanır).
import type { PayrollParams } from '@os/cost';
import type { OrgState, ScenarioOp } from '@os/domain';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { largeOrg } from '../chart/testFixtures.ts';
import type { ParamsRow } from '../chart/payrollYear.ts';
import { approveSummary } from './data.ts';
import { ApproveDialog } from './ScenarioDialogs.tsx';

const P: PayrollParams = {
  year: 2026,
  minWageGross: 1_000_000,
  sgkCeilingMultiplier: 9,
  employee: { sgk: 0.14, unemployment: 0.01 },
  employer: { sgk: 0.2075, incentivePoints: 0.05, unemployment: 0.02 },
  sgdp: { employee: 0.075, employer: 0.2475 },
  stampTaxRate: 0,
  incomeTaxBrackets: [{ upTo: 10_000_000, rate: 0.15 }, { upTo: null, rate: 0.2 }],
  minWageExemption: false,
  verified: false,
  sourceNote: 'test: sentetik',
};
const P25: PayrollParams = { ...P, year: 2025, minWageGross: 800_000 };
/** Canlı 2026'yı seçer (en yeni yıl). */
const rows: ParamsRow[] = [{ year: 2025, params: P25 }, { year: 2026, params: P }];

function ops(s: OrgState): ScenarioOp[] {
  const heads = new Set([...s.departments.map((d) => d.headPersonId), ...s.units.map((u) => u.headPersonId)]);
  const leaf = s.people.find((p) => p.active && !heads.has(p.id) && !s.people.some((q) => q.managerId === p.id))!;
  return [{ id: 'op1', createdAt: '2026-12-08T00:00:00Z', createdBy: 'u1', body: { kind: 'removePerson', personId: leaf.id } }];
}

const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").trim();
/** Öngörü kutusunun etiketi (dt) ve açıklaması; tutar (dd) alınmaz. Öngörü yoksa null. */
function projection(paramsYear: number, raisePct: number): { label: string; hint: string } | null {
  const live = largeOrg();
  const summary = approveSummary(live, rows, { paramsYear, raisePct, status: 'draft' }, ops(live));
  const html = renderToStaticMarkup(createElement(ApproveDialog, {
    open: true, onClose: () => {}, name: 'S', summary, opCount: 1, failing: 0, busy: false, onConfirm: () => {},
  }));
  const box = /<div class="approve-proj">([\s\S]*?)<\/div>\s*<\/dl>\s*<p class="field-hint">([\s\S]*?)<\/p>/.exec(html);
  if (!box) return null;
  const dt = /<dt>([\s\S]*?)<\/dt>/.exec(box[1]!);
  return { label: text(dt?.[1] ?? ''), hint: text(box[2]!) };
}

describe('onay öngörüsünün etiketi tutarın içerdiğini söyler (Z13)', () => {
  it('yalnız artış (aynı parametre yılı): "Ücret artışı %10 etkisi"', () => {
    const p = projection(2026, 10)!;
    expect(p.label).toBe('Ücret artışı %10 etkisi (öngörü)');
    expect(p.hint.includes('Artışlı görünüm')).toBe(true);
  });
  it('yalnız parametre yılı (artışsız): "Parametre yılı 2025 etkisi"', () => {
    const p = projection(2025, 0)!;
    expect(p.label).toBe('Parametre yılı 2025 etkisi (öngörü)');
    expect(p.hint.includes('parametre yılı')).toBe(true);
  });
  it('artış ve başka parametre yılı: etiket ikisini de söyler', () => {
    const p = projection(2025, 10)!;
    expect(p.label).toBe('Ücret artışı %10 ve parametre yılı 2025 etkisi (öngörü)');
    expect(p.hint.includes('Artışlı görünüm') && p.hint.includes('parametre yılı'), 'açıklama ikisini de söyler').toBe(true);
  });
  it('kesirli artış Türkçe yüzde biçiminde (formatPercentTR)', () => {
    expect(projection(2026, 2.5)!.label).toBe('Ücret artışı %2,5 etkisi (öngörü)');
  });
  it('artışsız ve aynı yıl: öngörü kutusu yok', () => {
    expect(projection(2026, 0)).toBeNull();
  });
});
