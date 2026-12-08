import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasKey, t } from '../i18n/tr.ts';
import { ACTION_KEYS, actionLabel, actorLabel, auditSource, auditSearch, stripMoney } from './auditModel.ts';

const SERVER_SRC = join(import.meta.dirname, '../../../server/src');

/** Sunucu kaynağındaki her denetim işlem kodu (`action: 'alan.ad'`), test dosyaları hariç. */
function serverActions(): string[] {
  const out = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) {
        for (const m of readFileSync(p, 'utf8').matchAll(/action:\s*'([a-z_]+(?:\.[a-z_]+)+)'/g)) out.add(m[1]!);
      }
    }
  };
  walk(SERVER_SRC);
  return [...out].sort();
}

describe('denetim işlem adları', () => {
  it('sunucunun yazdığı her işlem kodunun Türkçe adı var (yeni kod eklenip eşlenmezse test kırılır)', () => {
    const actions = serverActions();
    expect(actions.length).toBeGreaterThanOrEqual(28);
    const missing = actions.filter((a) => !(a in ACTION_KEYS));
    expect(missing).toEqual([]);
    for (const a of actions) {
      const key = ACTION_KEYS[a]!;
      expect(hasKey(key)).toBe(true);
      expect(actionLabel(a)).toBe(t(key));
      expect(actionLabel(a)).not.toMatch(/[a-z]+\.[a-z]+/);
    }
  });
  it('eşlemede sunucuda olmayan (ölü) kod yok', () => {
    const actions = new Set(serverActions());
    expect(Object.keys(ACTION_KEYS).filter((a) => !actions.has(a))).toEqual([]);
  });
  it('bilinmeyen kod ham gösterilmez', () => {
    expect(actionLabel('x.y')).toBe(t('audit.action.unknown'));
  });
});

describe('denetim ayrıntısı: maaş/maliyet asla gösterilmez', () => {
  it('stripMoney ücret/tutar/maliyet anahtarlarını her derinlikte atar', () => {
    const d = { email: 'a@b.c', payAmount: 1_234_500, after: { title: 'X', pay_amount: 5, cost: 7, annualCost: 9, net: 1, gross: 2 }, list: [{ amount: 3, name: 'N' }] };
    expect(stripMoney(d)).toEqual({ email: 'a@b.c', after: { title: 'X' }, list: [{ name: 'N' }] });
  });
  it('kaynak metni ayrıntıdaki tutarı içermez (ör. ileride ücret taşıyan bir kayıt)', () => {
    const s = auditSource({ action: 'person.update', resourceType: 'person', resourceId: 'p1', detail: { before: { title: 'A', payAmount: 98_765_400 }, after: { title: 'B', payAmount: 12_345_600 } } });
    expect(s).not.toMatch(/987|123|654|345/);
    expect(s).toContain(t('audit.resource.person'));
  });
  it('kaynak: kullanıcı e-postası, parametre yılı ve doğrulandı, senaryo adı, dışa aktarma türü', () => {
    expect(auditSource({ action: 'user.create', resourceType: 'user', resourceId: 'u', detail: { email: 'a@b.c', role: 'admin' } }))
      .toBe(`${t('audit.resource.user')} · a@b.c`);
    expect(auditSource({ action: 'params.update', resourceType: 'payroll_params', resourceId: '2026', detail: { year: 2026, verified: true } }))
      .toBe(`${t('audit.resource.payroll_params')} · 2026 · ${t('audit.detail.verified')}`);
    expect(auditSource({ action: 'scenario.create', resourceType: 'scenario', resourceId: 's', detail: { name: 'Plan', raisePct: 10, paramsYear: 2026 } }))
      .toBe(`${t('audit.resource.scenario')} · Plan`);
    expect(auditSource({ action: 'excel.export', resourceType: 'excel', resourceId: null, detail: { kind: 'staff', rows: 3 } }))
      .toBe(`${t('audit.resource.excel')} · ${t('audit.detail.export.staff')}`);
    expect(auditSource({ action: 'auth.denied', resourceType: null, resourceId: null, detail: { tid: 't', oid: 'o' } })).toBe(t('fmt.empty'));
  });
  it('aktör: e-posta, yoksa Sistem', () => {
    expect(actorLabel({ actorId: 'u', actorEmail: 'a@b.c' })).toBe('a@b.c');
    expect(actorLabel({ actorId: null, actorEmail: null })).toBe(t('audit.system'));
    expect(actorLabel({ actorId: 'u', actorEmail: null })).toBe(t('audit.deletedUser'));
  });
});

describe('süzgeç sorgusu', () => {
  it('yalnız dolu alanlar; tarih ISO gün; imleç', () => {
    expect(auditSearch({ actorId: '', action: '', from: '', to: '' })).toBe('');
    expect(auditSearch({ actorId: 'system', action: 'params.update', from: '2026-01-01', to: '2026-01-31' }, '42'))
      .toBe('?actorId=system&action=params.update&from=2026-01-01&to=2026-01-31&cursor=42');
  });
});
