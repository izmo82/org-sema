import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasKey, t } from '../i18n/tr.ts';
import { ACTION_KEYS, actionLabel, actorDisplay, actorLabel, auditSource, auditSearch, canClearFilter, personOptions, stripMoney } from './auditModel.ts';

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
  it('kaynak: kalan izin günü (2026-12-15) gün ve tarih, silmede "kaldırıldı"', () => {
    expect(auditSource({ action: 'leave_balance.update', resourceType: 'person', resourceId: 'p', detail: { before: null, after: { days: 12.5, asOf: '2026-12-01' } } }))
      .toBe(`${t('audit.resource.person')} · ${t('audit.detail.leaveDays', { d: '12,5', date: '01.12.2026' })}`);
    expect(auditSource({ action: 'leave_balance.update', resourceType: 'person', resourceId: 'p', detail: { before: { days: 3, asOf: '2026-12-01' }, after: null } }))
      .toBe(`${t('audit.resource.person')} · ${t('audit.detail.leaveCleared')}`);
    expect(actionLabel('leave_balance.update')).toBe(t('audit.action.leave_balance.update'));
  });
  it('kaynak: rapor indirme (2026-12-22) "Rapor · Çıkış planı PDF raporu · 7 kişi"; bilinmeyen tür yalnız kaynak', () => {
    expect(actionLabel('report.export')).toBe('Rapor indirildi');
    expect(auditSource({ action: 'report.export', resourceType: 'report', resourceId: null, detail: { kind: 'exitsPdf', rows: 7 } }))
      .toBe('Rapor · Çıkış planı PDF raporu · 7 kişi');
    expect(auditSource({ action: 'report.export', resourceType: 'report', resourceId: null, detail: { kind: 'x', rows: 7 } })).toBe('Rapor');
  });
  it('aktör: e-posta, yoksa Sistem', () => {
    expect(actorLabel({ actorId: 'u', actorEmail: 'a@b.c' })).toBe('a@b.c');
    expect(actorLabel({ actorId: null, actorEmail: null })).toBe(t('audit.system'));
    expect(actorLabel({ actorId: 'u', actorEmail: null })).toBe(t('audit.deletedUser'));
  });
});

describe('kişi adıyla gösterilir (e-posta ikinci satırda)', () => {
  it('ad varsa ad + e-posta; ad yoksa yalnız e-posta; aktörsüz Sistem', () => {
    expect(actorDisplay({ actorId: 'u', actorEmail: 'ayse.kaya@ornek.local', actorName: 'Ayşe Kaya' })).toEqual({ name: 'Ayşe Kaya', email: 'ayse.kaya@ornek.local' });
    expect(actorDisplay({ actorId: 'u', actorEmail: 'a@b.c', actorName: null })).toEqual({ name: 'a@b.c', email: null });
    expect(actorDisplay({ actorId: null, actorEmail: null, actorName: null })).toEqual({ name: t('audit.system'), email: null });
    expect(actorDisplay({ actorId: 'u', actorEmail: null, actorName: null })).toEqual({ name: t('audit.deletedUser'), email: null });
  });
  it('kişi süzgeci ada göre sıralı (Türkçe); adsız kişi e-postasıyla, aynı ad e-postayla ayrılır', () => {
    const opts = personOptions([
      { id: '1', email: 'zeynep@x.tr', displayName: 'Zeynep Ak' },
      { id: '2', email: 'cem.b@x.tr', displayName: 'Çağrı Er' },
      { id: '3', email: 'bos@x.tr', displayName: '  ' },
      { id: '4', email: 'ali.1@x.tr', displayName: 'Ali Can' },
      { id: '5', email: 'ali.2@x.tr', displayName: 'Ali Can' },
    ]);
    expect(opts).toEqual([
      { value: '4', label: 'Ali Can (ali.1@x.tr)' },
      { value: '5', label: 'Ali Can (ali.2@x.tr)' },
      { value: '3', label: 'bos@x.tr' },
      { value: '2', label: 'Çağrı Er' },
      { value: '1', label: 'Zeynep Ak' },
    ]);
  });
});

describe('süzgeci temizle', () => {
  it('herhangi bir alanda değer varken açık (ters aralık ve geçersiz yazım dahil); hepsi boşken kapalı', () => {
    const empty = { actorId: '', action: '', from: '', to: '' };
    expect(canClearFilter(empty, { fromBad: false, toBad: false })).toBe(false);
    expect(canClearFilter({ ...empty, from: '2026-03-10', to: '2026-03-01' }, { fromBad: false, toBad: false })).toBe(true);
    expect(canClearFilter(empty, { fromBad: true, toBad: false })).toBe(true);
    expect(canClearFilter({ ...empty, action: 'params.update' }, { fromBad: false, toBad: false })).toBe(true);
  });
});

describe('süzgeç sorgusu', () => {
  it('yalnız dolu alanlar; tarih ISO gün; imleç', () => {
    expect(auditSearch({ actorId: '', action: '', from: '', to: '' })).toBe('');
    expect(auditSearch({ actorId: 'system', action: 'params.update', from: '2026-01-01', to: '2026-01-31' }, '42'))
      .toBe('?actorId=system&action=params.update&from=2026-01-01&to=2026-01-31&cursor=42');
  });
});

describe('denetim: departman yetkisi (2026-12-11)', () => {
  it('kullanıcı ekleme/güncellemede kapsam okunur yazılır (kimlik gösterilmez)', () => {
    const u = `${t('audit.resource.user')} · a@b.c`;
    expect(auditSource({ action: 'user.update', resourceType: 'user', resourceId: 'u', detail: { email: 'a@b.c', before: { departments: 'all' }, after: { departments: ['d1', 'd2'] } } }))
      .toBe(`${u} · Departman yetkisi: 2 departman`);
    expect(auditSource({ action: 'user.update', resourceType: 'user', resourceId: 'u', detail: { email: 'a@b.c', before: { departments: ['d1'] }, after: { departments: 'all' } } }))
      .toBe(`${u} · Departman yetkisi: tüm departmanlar`);
    expect(auditSource({ action: 'user.create', resourceType: 'user', resourceId: 'u', detail: { email: 'a@b.c', role: 'user', departments: ['d1'] } }))
      .toBe(`${u} · Departman yetkisi: 1 departman`);
    // Rol değişikliğinde kapsam yoksa eskisi gibi
    expect(auditSource({ action: 'user.update', resourceType: 'user', resourceId: 'u', detail: { email: 'a@b.c', before: { role: 'user' }, after: { role: 'admin' } } })).toBe(u);
  });
});
