import type { PayrollParams } from '@os/cost';
import { describe, expect, it } from 'vitest';
import type { ParamsRow } from '../chart/payrollYear.ts';
import { t } from '../i18n/tr.ts';
import { closedNotice } from './closedNotice.ts';

const P = { year: 2026 } as PayrollParams;
const rows: ParamsRow[] = [{ year: 2025, params: { ...P, year: 2025 } }, { year: 2026, params: P }];

describe('closedNotice: kapalı senaryonun tek bildirimi (Task 14 fix 2 D)', () => {
  it('onaylı, artışsız, seçili yıl: değişiklik listeli sayfa geçmişi söyler; liste/dağıtım salt okunur + Excel aynı, liste yok', () => {
    const m = { status: 'approved' as const, paramsYear: 2026, raisePct: 0 };
    expect(closedNotice(m, rows, 'history')).toBe(t('scenario.closed.approved'));
    const ro = closedNotice(m, rows, 'readOnly');
    expect(ro).toBe(t('scenario.closed.approvedReadOnly'));
    expect(ro).toContain('salt okunur');
    expect(ro).not.toMatch(/değişiklik listesi/);
  });
  it('onaylı + artış ya da başka yıl: maliyetin senaryonun artışı ve yılıyla olduğunu söyler', () => {
    expect(closedNotice({ status: 'approved', paramsYear: 2026, raisePct: 10 }, rows, 'readOnly')).toContain('%10');
    const y = closedNotice({ status: 'approved', paramsYear: 2025, raisePct: 0 }, rows, 'history');
    expect(y).toContain('2025');
    expect(y.startsWith(t('scenario.closed.approved'))).toBe(true);
  });
  it('tek terim: "canlı veri" (canlı yapı değil)', () => {
    for (const page of ['history', 'readOnly'] as const) expect(closedNotice({ status: 'approved', paramsYear: 2026, raisePct: 5 }, rows, page)).not.toMatch(/canlı yapı/);
    expect(t('scenarioBar.approvedHint')).toMatch(/canlı veri/);
  });
  it('arşivlenmiş: kendi metni; taslak: boş', () => {
    expect(closedNotice({ status: 'archived', paramsYear: 2026, raisePct: 0 }, rows, 'history')).toBe(t('scenario.closed.archived'));
    expect(closedNotice({ status: 'draft', paramsYear: 2026, raisePct: 0 }, rows, 'readOnly')).toBe('');
  });
});
