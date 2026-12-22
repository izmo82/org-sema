// Denetim kaydı ekranının saf mantığı (testli): işlem kodu → Türkçe ad, aktör adı, "Kaynak" metni ve süzgeç sorgusu.
// Ayrıntı (detail) yalnız beyaz listedeki alanlardan okunur; ayrıca ücret/tutar/maliyet anahtarları her derinlikte
// atılır (bugün hiçbir kayıt taşımıyor; ileride taşırsa da ekrana çıkmaz). Ham JSON hiçbir zaman gösterilmez.
import { dayInputTR } from '../format.ts';
import { hasKey, t, type TrKey } from '../i18n/tr.ts';

/** Sunucunun yazdığı her işlem kodu (auditModel.test.ts sunucu kaynağıyla karşılaştırır). */
export const ACTION_KEYS: Readonly<Record<string, TrKey>> = {
  'auth.login': 'audit.action.auth.login',
  'auth.logout': 'audit.action.auth.logout',
  'auth.denied': 'audit.action.auth.denied',
  'user.create': 'audit.action.user.create',
  'user.update': 'audit.action.user.update',
  'params.update': 'audit.action.params.update',
  'exit_params.update': 'audit.action.exit_params.update',
  'leave_balance.update': 'audit.action.leave_balance.update',
  'settings.update': 'audit.action.settings.update',
  'backup.export': 'audit.action.backup.export',
  'backup.restore': 'audit.action.backup.restore',
  'privacy.retention': 'audit.action.privacy.retention',
  'privacy.subject_export': 'audit.action.privacy.subject_export',
  'scenario.create': 'audit.action.scenario.create',
  'scenario.update': 'audit.action.scenario.update',
  'scenario.op.add': 'audit.action.scenario.op.add',
  'scenario.op.remove': 'audit.action.scenario.op.remove',
  'scenario.approve': 'audit.action.scenario.approve',
  'scenario.archive': 'audit.action.scenario.archive',
  'person.create': 'audit.action.person.create',
  'person.update': 'audit.action.person.update',
  'person.leave': 'audit.action.person.leave',
  'photo.set': 'audit.action.photo.set',
  'photo.delete': 'audit.action.photo.delete',
  'excel.preview': 'audit.action.excel.preview',
  'excel.import': 'audit.action.excel.import',
  'excel.discard': 'audit.action.excel.discard',
  'excel.export': 'audit.action.excel.export',
  'report.export': 'audit.action.report.export',
  'budget.preview': 'audit.action.budget.preview',
  'budget.answers': 'audit.action.budget.answers',
  'budget.import': 'audit.action.budget.import',
  'budget.discard': 'audit.action.budget.discard',
  'budget.item.update': 'audit.action.budget.item.update',
  'budget.item.bulk': 'audit.action.budget.item.bulk',
  'budget.allocation.set': 'audit.action.budget.allocation.set',
  'budget.allocation.clear': 'audit.action.budget.allocation.clear',
  'budget.saving.set': 'audit.action.budget.saving.set',
  'budget.saving.clear': 'audit.action.budget.saving.clear',
  'budget.saving.clear_all': 'audit.action.budget.saving.clear_all',
  'budget.vendor.alias': 'audit.action.budget.vendor.alias',
  'budget.amount.set': 'audit.action.budget.amount.set',
  'budget.settings.update': 'audit.action.budget.settings.update',
  'hospital.create': 'audit.action.hospital.create',
  'hospital.update': 'audit.action.hospital.update',
  'hospital.reorder': 'audit.action.hospital.reorder',
  'department.update': 'audit.action.department.update',
  'unit.update': 'audit.action.unit.update',
};

export function actionLabel(action: string): string {
  const key = ACTION_KEYS[action];
  return key ? t(key) : t('audit.action.unknown');
}

/** Süzgeç seçenekleri: Türkçe ada göre sıralı. */
export function actionOptions(): { value: string; label: string }[] {
  const c = new Intl.Collator('tr');
  return Object.keys(ACTION_KEYS).map((value) => ({ value, label: actionLabel(value) })).sort((a, b) => c.compare(a.label, b.label));
}

export interface AuditItem {
  id: number;
  at: string;
  actorId: string | null;
  actorEmail: string | null;
  /** Kullanıcının görünen adı (boşsa null). */
  actorName?: string | null;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  detail: unknown;
}

/** Aktörsüz kayıt sistemin (saklama işi, giriş reddi, admin:add komutu); aktörü silinmiş kullanıcı ayrı adlandırılır. */
export function actorLabel(i: Pick<AuditItem, 'actorId' | 'actorEmail'>): string {
  if (i.actorEmail) return i.actorEmail;
  return i.actorId ? t('audit.deletedUser') : t('audit.system');
}

/** Ekrandaki kişi: adı (yoksa e-postası ya da Sistem/silinmiş kullanıcı) ve ad varken ikinci satırdaki e-posta. */
export function actorDisplay(i: Pick<AuditItem, 'actorId' | 'actorEmail' | 'actorName'>): { name: string; email: string | null } {
  const name = i.actorName?.trim();
  if (name && i.actorEmail) return { name, email: i.actorEmail };
  return { name: actorLabel(i), email: null };
}

const collator = new Intl.Collator('tr');

/** Kişi süzgecinin seçenekleri: ada göre sıralı; adsız kişi e-postasıyla, aynı adı taşıyanlar e-postayla ayrılır. */
export function personOptions(users: readonly { id: string; email: string; displayName: string }[]): { value: string; label: string }[] {
  const named = users.map((u) => ({ u, name: u.displayName.trim() || u.email }));
  const count = new Map<string, number>();
  for (const x of named) count.set(x.name, (count.get(x.name) ?? 0) + 1);
  return named
    .sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.u.email, b.u.email))
    .map(({ u, name }) => ({ value: u.id, label: (count.get(name) ?? 0) > 1 && name !== u.email ? `${name} (${u.email})` : name }));
}

const MONEY_KEY = /^(pay.*|.*amount.*|.*cost.*|.*salary.*|net|gross|.*maas.*|.*maaş.*|.*ucret.*|.*ücret.*|.*maliyet.*|.*tutar.*)$/i;

/** Ücret, tutar ve maliyet anahtarlarını her derinlikte atar. */
export function stripMoney(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripMoney);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!MONEY_KEY.test(k)) out[k] = stripMoney(x);
    return out;
  }
  return v;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
const count = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });

function resourceLabel(type: string | null): string | null {
  if (!type) return null;
  const key = `audit.resource.${type}`;
  return hasKey(key) ? t(key) : null;
}

/** Ayrıntıdan okunabilir, değer sızdırmayan kısa özet (yalnız beyaz listedeki alanlar). */
function detailSummary(action: string, raw: unknown, resourceId: string | null): string[] {
  const d = obj(stripMoney(raw));
  const after = obj(d.after);
  switch (action) {
    case 'user.create':
    case 'user.update': {
      const e = str(d.email);
      // Departman yetkisi (2026-12-11): kimlikler değil, yalnız "tümü" ya da sayı
      const deps = action === 'user.create' ? d.departments : after.departments;
      const scope = deps === 'all' ? t('audit.detail.depsAll')
        : Array.isArray(deps) ? t('audit.detail.depsSome', { n: count.format(deps.length) }) : null;
      return [...(e ? [e] : []), ...(scope ? [scope] : [])];
    }
    case 'params.update':
    case 'exit_params.update': {
      const y = num(d.year) ?? (resourceId && /^\d{4}$/.test(resourceId) ? Number(resourceId) : null);
      const out = y !== null ? [String(y)] : [];
      if (typeof d.verified === 'boolean') out.push(t(d.verified ? 'audit.detail.verified' : 'audit.detail.unverified'));
      return out;
    }
    case 'leave_balance.update': {
      // Kalan izin günü (2026-12-15): gün ve tarih (ücret değil); silmede "kaldırıldı".
      if (d.after === null) return [t('audit.detail.leaveCleared')];
      const days = typeof after.days === 'number' && Number.isFinite(after.days) ? after.days : null;
      const date = typeof after.asOf === 'string' ? dayInputTR(after.asOf) : '';
      return days === null || !date ? [] : [t('audit.detail.leaveDays', { d: String(days).replace('.', ','), date })];
    }
    case 'settings.update': {
      if (d.key !== 'retention') return [];
      const days = num(after.leaverPurgeDays);
      return [t('audit.detail.retention'), days === null ? t('audit.detail.retentionOff') : t('audit.detail.days', { n: count.format(days) })];
    }
    case 'backup.export':
    case 'backup.restore': {
      const n = num(d.people);
      const ph = num(d.photos);
      return n === null ? [] : [t('audit.detail.backup', { n: count.format(n), photos: count.format(ph ?? 0) })];
    }
    case 'privacy.retention': {
      const n = num(d.count);
      return n === null ? [] : [t('audit.detail.people', { n: count.format(n) })];
    }
    case 'scenario.create':
    case 'scenario.update': {
      const n = str(d.name);
      return n ? [n] : [];
    }
    case 'person.create': {
      const n = [str(d.firstName), str(d.lastName)].filter(Boolean).join(' ');
      return n ? [n] : [];
    }
    case 'excel.export': {
      const k = str(d.kind);
      return k === 'staff' || k === 'allocation' ? [t(`audit.detail.export.${k}`)] : [];
    }
    case 'report.export': {
      const n = num(d.rows);
      return d.kind === 'exitsPdf' && n !== null ? [t('audit.detail.report.exitsPdf', { n: count.format(n) })] : [];
    }
    case 'excel.preview':
    case 'excel.import': {
      const p = obj(d.people);
      const add = num(p.add);
      const upd = num(p.update);
      if (add === null || upd === null) return [];
      return [t('audit.detail.importCounts', { add: count.format(add), update: count.format(upd) })];
    }
    case 'hospital.create':
    case 'hospital.update':
    case 'department.update':
    case 'unit.update': {
      const n = str(after.name);
      return n ? [n] : [];
    }
    default:
      return [];
  }
}

/** "Kaynak" sütunu: kayıt türü · özet (ör. "Kullanıcı · ayse@kurum.local"). Hiçbiri yoksa "—". */
export function auditSource(i: Pick<AuditItem, 'action' | 'resourceType' | 'resourceId' | 'detail'>): string {
  const parts = [resourceLabel(i.resourceType), ...detailSummary(i.action, i.detail, i.resourceId)].filter((x): x is string => Boolean(x));
  return parts.length ? parts.join(' · ') : t('fmt.empty');
}

export interface AuditFilter { actorId: string; action: string; from: string; to: string }
export const EMPTY_AUDIT_FILTER: AuditFilter = { actorId: '', action: '', from: '', to: '' };

/** "Süzgeci temizle" açık mı: herhangi bir alanda değer ya da geçersiz yazım varsa (uygulanmamış ters aralık dahil). */
export function canClearFilter(typed: AuditFilter, bad: { fromBad: boolean; toBad: boolean }): boolean {
  return Boolean(typed.actorId || typed.action || typed.from || typed.to || bad.fromBad || bad.toBad);
}

/** GET /api/audit sorgusu: yalnız dolu süzgeçler (kimlik, kod, ISO gün; değer yok) ve imleç. */
export function auditSearch(f: AuditFilter, cursor?: string | null): string {
  const p = new URLSearchParams();
  if (f.actorId) p.set('actorId', f.actorId);
  if (f.action) p.set('action', f.action);
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  if (cursor) p.set('cursor', cursor);
  const s = p.toString();
  return s ? `?${s}` : '';
}

const timeFmt = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
/** Zaman damgası İstanbul saatiyle: "8 Ara 2026 11:24". */
export function auditTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? t('fmt.empty') : timeFmt.format(d);
}
