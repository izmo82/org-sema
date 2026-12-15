// Kabuğun saf mantığı (React'siz, birim testli): antet yuvası sayaçları, çalışma bağlamı yığını, telefon rayı kaydırma.
import { t, type TrKey } from '../i18n/tr.ts';

/** Antetteki ekran yuvaları: kapsam hücresi, serbest alan (varsayılan ipucu), ekran eylemleri. */
export type SlotName = 'scope' | 'main' | 'actions';
export type SlotCounts = Readonly<Record<SlotName, number>>;
export const EMPTY_SLOTS: SlotCounts = Object.freeze({ scope: 0, main: 0, actions: 0 });

export function adjustSlot(c: SlotCounts, name: SlotName, delta: 1 | -1): SlotCounts {
  return { ...c, [name]: Math.max(0, c[name] + delta) };
}

/** Senaryo bağlamı (Task 11 sağlar). null = canlı yapı. */
export interface ScenarioRef {
  name: string;
  revision: number;
  /** Senaryo durumu: antet ipucu onaylıda "değişiklikler canlı veride", arşivlenmişte "salt okunur" der. */
  status?: 'draft' | 'approved' | 'archived';
}
type Entry = readonly [id: number, ref: ScenarioRef];

export function pushScenario(stack: readonly Entry[], id: number, ref: ScenarioRef): Entry[] {
  return [...stack.filter(([i]) => i !== id), [id, ref]];
}
export function popScenario(stack: readonly Entry[], id: number): Entry[] {
  return stack.filter(([i]) => i !== id);
}
export function currentScenario(stack: readonly Entry[]): ScenarioRef | null {
  return stack.length ? stack[stack.length - 1]![1] : null;
}

/** Antet ipucu: canlı, taslak senaryo, onaylanmış ya da arşivlenmiş senaryo. */
export function scenarioHintKey(s: ScenarioRef | null) {
  if (!s) return 'scenarioBar.liveHint' as const;
  if (s.status === 'approved') return 'scenarioBar.approvedHint' as const;
  if (s.status === 'archived') return 'scenarioBar.archivedHint' as const;
  return 'scenarioBar.scenarioHint' as const;
}

/**
 * Antetin serbest alanındaki ipucu. Maliyet ekranlarında çalışma bağlamını anlatır; yönetim ekranları senaryodan
 * bağımsız (Parametreler canlıya kaydeder) olduğu için orada ekrana özgü, doğru bir cümle (ya da boş) gösterilir.
 */
export function barHint(pathname: string, s: ScenarioRef | null, isAdmin: boolean): string {
  // Bütçe ekranı canlı kadroyu kullanır; senaryo bağlamı yoktur (Task 8)
  if (/^\/butce\/?$/.test(pathname)) return t('budget.barHint');
  const m = /^\/yonetim(?:\/([^/]+))?\/?$/.exec(pathname);
  if (!m) return t(scenarioHintKey(s));
  switch (m[1]) {
    case 'parametreler': return t(isAdmin ? 'manageHint.paramsAdmin' : 'manageHint.paramsUser');
    case 'kullanicilar': return isAdmin ? t('manageHint.users') : '';
    case 'denetim': return isAdmin ? t('manageHint.audit') : '';
    case 'ayarlar': return isAdmin ? t('manageHint.settings') : '';
    case 'yedekleme': return isAdmin ? t('manageHint.backup') : '';
    default: return '';
  }
}

/** Rota → belge başlığındaki ekran adı (raydaki adla aynı; karşılaştırma ve bulunamayan adres kendi adıyla). */
const TITLE_KEYS: readonly (readonly [RegExp, TrKey])[] = [
  [/^\/sema\/?$/, 'nav.sema'],
  [/^\/liste\/?$/, 'nav.liste'],
  [/^\/hastane-ozeti\/?$/, 'nav.hastaneOzeti'],
  [/^\/hastaneler\/?$/, 'nav.hastaneler'],
  [/^\/dagitim\/?$/, 'nav.dagitim'],
  [/^\/butce\/?$/, 'nav.butce'],
  [/^\/senaryolar\/?$/, 'nav.senaryolar'],
  [/^\/senaryolar\/karsilastir\/?$/, 'page.karsilastir'],
  [/^\/cikislar\/?$/, 'nav.cikislar'],
  [/^\/yonetim\/kullanicilar\/?$/, 'nav.kullanicilar'],
  [/^\/yonetim\/parametreler\/?$/, 'nav.parametreler'],
  [/^\/yonetim\/cikis-haklari\/?$/, 'nav.cikisHaklari'],
  [/^\/yonetim\/izinler\/?$/, 'nav.izinler'],
  [/^\/yonetim\/ice-aktar\/?$/, 'nav.iceAktar'],
  [/^\/yonetim\/denetim\/?$/, 'nav.denetim'],
  [/^\/yonetim\/ayarlar\/?$/, 'nav.ayarlar'],
  [/^\/yonetim\/yedekleme\/?$/, 'nav.yedekleme'],
];

/**
 * Belge başlığı (WCAG 2.4.2, F-B3): "<Ekran> · Organizasyon şeması"; senaryo açıkken "<Ekran> · Senaryo: <ad> ·
 * Organizasyon şeması". Yönlendirme rotaları ("/", "/yonetim") hedef ekran açılınca kendi başlığını alır.
 */
export function documentTitle(pathname: string, s: ScenarioRef | null): string {
  const key = TITLE_KEYS.find(([re]) => re.test(pathname))?.[1] ?? 'page.notFound';
  const parts = [t(key)];
  if (s) parts.push(t('title.scenario', { name: s.name }));
  parts.push(t('app.name'));
  return parts.join(' · ');
}

/** Bağlam hücresinin değeri: "Canlı yapı" ya da "Senaryo: <ad> · Sürüm n". */
export function contextText(s: ScenarioRef | null): string {
  return s ? t('scenarioBar.scenarioValue', { name: s.name, n: s.revision }) : t('scenarioBar.live');
}

/** Antette iki parça: ad (dar alanda önce "…" ile kısalır) ve "· Sürüm n" (hiç kısalmaz). Birleşimi contextText. */
export function contextParts(s: ScenarioRef | null): { name: string; revision: string | null } {
  if (!s) return { name: t('scenarioBar.live'), revision: null };
  return { name: t('scenarioBar.scenarioName', { name: s.name }), revision: t('scenarioBar.scenarioRevision', { n: s.revision }) };
}

/**
 * Geniş antette (≥1025) senaryo adının en az genişliği, karakter (ch) cinsinden (Task 17 fix round 2 Z5): ön ek
 * ("Senaryo: ") + adın 12 karakteri + "…" ve harf genişliği payı. Daha kısa ad kendi uzunluğunda kalır.
 */
export function nameMinCh(name: string): number {
  const prefix = t('scenarioBar.scenarioName', { name: '' }).length;
  return Math.min(name.length, prefix + 12 + 3);
}

/** Sağ kenardaki solma payı (px): bu payın altında kalan öğe görünmüyor sayılır (shell.css mask-image ile aynı). */
export const RAIL_FADE_PX = 40;

/**
 * Yatay raydaki etkin öğe görünmüyorsa ortalayan scrollLeft; görünüyorsa ya da ray taşmıyorsa null.
 * item.left ray içeriğinin başına göredir (kaydırmadan bağımsız).
 */
export function railScrollTarget(
  view: { scrollLeft: number; clientWidth: number; scrollWidth: number },
  item: { left: number; width: number },
): number | null {
  const max = view.scrollWidth - view.clientWidth;
  if (max <= 0) return null;
  const visibleFrom = view.scrollLeft;
  const visibleTo = view.scrollLeft + view.clientWidth - RAIL_FADE_PX;
  if (item.left >= visibleFrom && item.left + item.width <= visibleTo) return null;
  const centered = item.left + item.width / 2 - view.clientWidth / 2;
  return Math.min(max, Math.max(0, centered));
}

/**
 * Aynı bağlamı paylaşan ekran grupları: grup içinde geçerken açık senaryo ve filtre (URL'deki kimlikler) taşınır.
 * Şema ↔ liste; Hastaneler ↔ Hastane özeti (2026-12-09).
 */
const SHARED_CONTEXT: readonly (readonly string[])[] = [['/sema', '/liste'], ['/hastaneler', '/hastane-ozeti']];

/** Ray bağlantısının arama dizesi: aynı gruptaki ekranlar arasında geçerli dize ('?…'), diğer her yerde ''. */
export function carriedSearch(to: string, pathname: string, search: string): string {
  return SHARED_CONTEXT.some((g) => g.includes(to) && g.includes(pathname)) ? search : '';
}

/** "Canlıya dön" bağlantısının arama dizesi: senaryo parametresi düşer, filtre ve diğerleri kalır ('?…' ya da ''). */
export function liveSearch(search: string): string {
  const p = new URLSearchParams(search);
  p.delete('senaryo');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/**
 * Geniş ekranda (≥1025) antet tek satır ölçülür; en sağdaki hücre (oturum) antedin dışına taşıyorsa ipucu, tablette
 * olduğu gibi ikinci satıra iner (gizlenmez). Ekranın kendi içeriği (ipucu yok) kendi içinde daralır; katlanmaz.
 * ≤1024 CSS ile hep iki satırdır. Alt piksel yuvarlaması için 0,5 px pay.
 */
export function foldTitleBlock(m: { wide: boolean; hint: boolean; barRight: number; contentRight: number }): boolean {
  return m.wide && m.hint && m.contentRight > m.barRight + 0.5;
}
