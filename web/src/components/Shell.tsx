// Uygulama kabuğu: solda açık dar ray (ikon + etiket), üstte pafta antedi gibi başlık bloğu (senaryo çubuğu),
// altında içerik. Telefonda ray üstte yatay kaydırılan şerit olur; oturum ve çıkış antetin "Oturum" hücresine geçer.
// Kullanıcı rolü okuyabildiği her şeyi salt okunur görür (yazma denetimleri ekranlarda gizlenir). Sunucunun yalnız
// yöneticiye açtığı ekranlar (Kullanıcılar, İçe aktar, Denetim, Ayarlar; `adminOnly`) kullanıcı rolünün rayında yoktur:
// ölü bağlantı olmaz; doğrudan adreste App.tsx "yalnız yöneticilere açık" durumunu gösterir.
//
// Antet yuva API'si (ekranlar kullanır; ayrıntı docs/DESIGN.md "Başlık bloğu"):
//   <ScenarioMode name revision />  bağlıyken kabuk senaryo bağlamındadır (Task 11 sağlar; kabuk senaryo uydurmaz)
//   <BarScope>…</BarScope>          "Kapsam" hücresinin değeri (ör. "12 hastane · 214 kişi")
//   <BarActions>…</BarActions>      ekran eylemleri hücresi (araç çubuğu yerine)
//   <ScenarioBar>…</ScenarioBar>    serbest alan (varsayılan ipucunun yerine)
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { t, type TrKey } from '../i18n/tr.ts';
import { prefersReducedMotion } from '../motion.ts';
import { useLiveOrg } from '../scenario/data.ts';
import { useLogout, useSession } from '../session.tsx';
import { Avatar } from './Avatar.tsx';
import { Icon, type IconName } from './Icon.tsx';
import {
  OVERLAY_SELECTOR, escExitsFullscreen, isEditableTarget, isWorkScreen, readFullscreenPref, writeFullscreenPref,
} from './fullscreenModel.ts';
import {
  EMPTY_SLOTS, adjustSlot, carriedSearch, contextParts, contextText, currentScenario, documentTitle, foldTitleBlock, nameMinCh, popScenario, pushScenario, railScrollTarget, barHint,
  type ScenarioRef, type SlotCounts, type SlotName,
} from './shellModel.ts';

interface NavItem { to: string; label: TrKey; icon: IconName; adminOnly?: boolean; allDepartmentsOnly?: boolean }

export const MAIN_NAV: readonly NavItem[] = [
  { to: '/sema', label: 'nav.sema', icon: 'chart' },
  { to: '/liste', label: 'nav.liste', icon: 'list' },
  { to: '/hastane-ozeti', label: 'nav.hastaneOzeti', icon: 'matrix' },
  { to: '/hastaneler', label: 'nav.hastaneler', icon: 'hospital' },
  { to: '/dagitim', label: 'nav.dagitim', icon: 'distribute' },
  // Bütçe departmana bölünmez: yalnız tüm departmanları görenler (departman yetkisi, 2026-12-11)
  { to: '/butce', label: 'nav.butce', icon: 'budget', allDepartmentsOnly: true },
  { to: '/senaryolar', label: 'nav.senaryolar', icon: 'scenarios' },
  // Çıkışı planlananlar özeti (kullanıcı isteği, 2026-12-14; Senaryolar'ın altı, iki rol)
  { to: '/cikislar', label: 'nav.cikislar', icon: 'exits' },
];

export const MANAGE_NAV: readonly NavItem[] = [
  { to: '/yonetim/kullanicilar', label: 'nav.kullanicilar', icon: 'users', adminOnly: true },
  { to: '/yonetim/parametreler', label: 'nav.parametreler', icon: 'sliders' },
  // Çıkış hakları parametreleri (2026-12-15; iki rol, kullanıcı salt okunur)
  { to: '/yonetim/cikis-haklari', label: 'nav.cikisHaklari', icon: 'scales' },
  // İzinler ve işe giriş tarihleri (2026-12-15; iki rol, kullanıcı salt okunur)
  { to: '/yonetim/izinler', label: 'nav.izinler', icon: 'calendar' },
  { to: '/yonetim/ice-aktar', label: 'nav.iceAktar', icon: 'import', adminOnly: true },
  { to: '/yonetim/denetim', label: 'nav.denetim', icon: 'audit', adminOnly: true },
  { to: '/yonetim/ayarlar', label: 'nav.ayarlar', icon: 'settings', adminOnly: true },
  { to: '/yonetim/yedekleme', label: 'nav.yedekleme', icon: 'backup', adminOnly: true },
];

/** Kullanıcının rayda gördüğü ana girişler: departmanlarla sınırlı kullanıcıda Bütçe yok. */
export function mainNav(allDepartments: boolean): readonly NavItem[] {
  return allDepartments ? MAIN_NAV : MAIN_NAV.filter((i) => !i.allDepartmentsOnly);
}

/** Rolün rayda gördüğü yönetim girişleri. */
export function manageNav(isAdmin: boolean): readonly NavItem[] {
  return isAdmin ? MANAGE_NAV : MANAGE_NAV.filter((i) => !i.adminOnly);
}

// --- Antet yuvaları ve çalışma bağlamı ---

interface ShellApi {
  slots: Readonly<Record<SlotName, HTMLElement | null>>;
  claim: (name: SlotName) => () => void;
  enterScenario: (id: number, ref: ScenarioRef) => () => void;
  /** Ekrandan ayrılma koruması (kaydedilmemiş değişiklik): ray bağlantısı önce bunu sorar. */
  guardLeave: (g: LeaveGuard) => () => void;
  leaveGuard: () => LeaveGuard | null;
}
/** true dönerse gezinme durdurulur; koruma kullanıcıya sorar ve onaylanırsa go() ile gider. */
type LeaveGuard = (go: () => void) => boolean;
const ShellContext = createContext<ShellApi>({
  slots: { scope: null, main: null, actions: null },
  claim: () => () => {},
  enterScenario: () => () => {},
  guardLeave: () => () => {},
  leaveGuard: () => null,
});

/**
 * Ekran içi gezinme ve sayfa durumunu değiştiren eylemler (senaryo seçici, "Canlıya dön", onay) için aynı koruma:
 * dönen işlev, koruma varsa önce sorar (onaylanınca go), yoksa go'yu hemen çağırır. true: koruma araya girdi.
 */
export function useGuarded(): (go: () => void) => boolean {
  const { leaveGuard } = useContext(ShellContext);
  return useCallback((go: () => void) => {
    const guard = leaveGuard();
    if (guard && guard(go)) return true;
    go();
    return false;
  }, [leaveGuard]);
}

/**
 * Kaydedilmemiş değişiklik varken raydan başka ekrana geçişi ve çıkışı durdurur; onBlocked(go) onay penceresini açar,
 * onaylanınca go() çağrılır. Sekme kapatma/yenilemede tarayıcının kendi uyarısı (beforeunload).
 */
export function useLeaveGuard(active: boolean, onBlocked: (go: () => void) => void) {
  const { guardLeave } = useContext(ShellContext);
  const cb = useRef(onBlocked);
  useEffect(() => { cb.current = onBlocked; });
  useEffect(() => {
    if (!active) return;
    const off = guardLeave((go) => { cb.current(go); return true; });
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', unload);
    return () => { off(); window.removeEventListener('beforeunload', unload); };
  }, [active, guardLeave]);
}

function useSlotPortal(name: SlotName, children: ReactNode) {
  const { slots, claim } = useContext(ShellContext);
  useEffect(() => claim(name), [claim, name]);
  const el = slots[name];
  return el ? createPortal(children, el) : null;
}

/** Ekranın serbest antet içeriği (varsayılan ipucunun yerine). */
export function ScenarioBar({ children }: { children: ReactNode }) {
  return useSlotPortal('main', children);
}

/** "Kapsam" hücresi: ekranın neyi gösterdiği (ör. t('scenarioBar.scopeCount', { hospitals, people })). */
export function BarScope({ children }: { children: ReactNode }) {
  return useSlotPortal('scope', (
    <TitleCell label={t('scenarioBar.scopeLabel')} className="title-cell--scope">{children}</TitleCell>
  ));
}

/** Ekran eylemleri hücresi: ekranlar kendi araç çubuğunu icat etmez, düğmelerini buraya koyar. */
export function BarActions({ children }: { children: ReactNode }) {
  return useSlotPortal('actions', children);
}

/**
 * Bağlıyken kabuk senaryo bağlamındadır: antet bordo çizgi + "Senaryo: <ad> · Sürüm n", tuval ızgarası bordoya çalar.
 * Yalnız gerçek bir senaryo açıkken (Task 11) kullanılır.
 */
export function ScenarioMode({ name, revision, status = 'draft' }: ScenarioRef) {
  const { enterScenario } = useContext(ShellContext);
  const [id] = useState(() => ++scenarioSeq);
  useEffect(() => enterScenario(id, { name, revision, status }), [enterScenario, id, name, revision, status]);
  return null;
}
let scenarioSeq = 0;

/** Başlık bloğu hücresi: küçük alan adı + değer (pafta antetindeki gibi). */
export function TitleCell({ label, children, grow, className }: {
  label: string; children: ReactNode; grow?: boolean; className?: string;
}) {
  const cls = ['title-cell', grow && 'title-cell--grow', className].filter(Boolean).join(' ');
  return (
    <div className={cls}>
      <span className="title-cell__label">{label}</span>
      <span className="title-cell__value">{children}</span>
    </div>
  );
}

function RevisionMark() {
  return (
    <svg className="rev-mark" viewBox="0 0 14 12" aria-hidden="true" focusable="false">
      <path d="M7 1.2 12.9 10.8H1.1Z" />
    </svg>
  );
}

function ContextCell({ scenario }: { scenario: ScenarioRef | null }) {
  const text = contextText(scenario);
  const parts = contextParts(scenario);
  return (
    <div
      className={scenario ? 'title-cell title-cell--context is-scenario' : 'title-cell title-cell--context'}
      // geniş antette hücrenin en az genişliği (ch): adın okunur kısmı + " · Sürüm n" (Z5; shell.css)
      style={scenario ? ({ '--ctx-min': nameMinCh(parts.name) + ` ${parts.revision ?? ''}`.length } as CSSProperties) : undefined}
    >
      <span className="title-cell__label">{t('scenarioBar.label')}</span>
      <span className="title-cell__value" title={text}>
        {scenario ? <RevisionMark /> : <span className="context-mark" aria-hidden="true" />}
        <span className="title-cell__text">
          <span className="title-cell__name">{parts.name}</span>
          {parts.revision && <span className="title-cell__rev">{` ${parts.revision}`}</span>}
        </span>
      </span>
    </div>
  );
}

function splitName(displayName: string, email: string): { firstName: string; lastName: string } {
  const parts = (displayName.trim() || email.split('@')[0] || '').split(/[\s._-]+/).filter(Boolean);
  return { firstName: parts[0] ?? '', lastName: parts.length > 1 ? parts[parts.length - 1]! : '' };
}

/**
 * Çıkış düğmeleri (ray altı, telefonda oturum hücresi): kaydedilmemiş değişiklik varsa ekrandan ayrılmadaki onay
 * penceresi açılır (raydaki bağlantılarla aynı koruma); onaylanınca çıkış yapılır. Koruma yoksa doğrudan çıkış.
 */
function useGuardedLogout() {
  const logout = useLogout();
  const { leaveGuard } = useContext(ShellContext);
  const onLogout = () => {
    const go = () => logout.mutate();
    const guard = leaveGuard();
    if (guard && guard(go)) return;
    go();
  };
  return { onLogout, pending: logout.isPending };
}

/** Oturum hücresi: rol (salt okunur notu); telefonda ayrıca baş harf rozeti ve çıkış (ray altı orada yok). */
function SessionCell() {
  const { user, isAdmin, allDepartments } = useSession();
  const logout = useGuardedLogout();
  // Departmanlarla sınırlı kullanıcı: gördüğü departmanlar (süzülmüş yapıdaki departmanlar = kapsamı)
  const org = useLiveOrg();
  if (!user) return null;
  const name = user.displayName.trim() || user.email;
  const deptNames = allDepartments ? null : (org.data?.departments ?? []).map((d) => d.name).sort(new Intl.Collator('tr').compare);
  return (
    <TitleCell label={t('session.user')} className="title-cell--session">
      <span className="session-role">
        <span className="session-role__name">{isAdmin ? t('session.role.admin') : t('session.role.user')}</span>
        {!isAdmin && <span className="role-note">{t('scenarioBar.readOnly')}</span>}
        {deptNames && (
          <span className="role-note role-note--scope" title={deptNames.join(', ')}>
            {deptNames.length === 0 ? t('session.scope.none') : t('session.scope.some', { names: deptNames.join(', ') })}
          </span>
        )}
      </span>
      <span className="session-phone">
        <span title={name}>
          <Avatar person={splitName(user.displayName, user.email)} size="sm" />
          <span className="sr-only">{name}</span>
        </span>
        <button
          type="button"
          className="icon-button"
          onClick={logout.onLogout}
          disabled={logout.pending}
          aria-label={logout.pending ? t('session.loggingOut') : t('session.logout')}
          title={t('session.logout')}
        >
          <Icon name="logout" size={20} />
        </button>
      </span>
    </TitleCell>
  );
}

function RailLink({ item }: { item: NavItem }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { leaveGuard } = useContext(ShellContext);
  const to = { pathname: item.to, search: carriedSearch(item.to, pathname, search) };
  return (
    <li>
      <NavLink
        to={to}
        className="rail__link"
        onClick={(e) => {
          const guard = leaveGuard();
          if (!guard || item.to === pathname || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          if (guard(() => { void navigate(to); })) e.preventDefault();
        }}
      >
        <Icon name={item.icon} size={22} />
        <span className="rail__label">{t(item.label)}</span>
      </NavLink>
    </li>
  );
}

function RailFoot() {
  const { user } = useSession();
  const logout = useGuardedLogout();
  if (!user) return null;
  const name = user.displayName.trim() || user.email;
  return (
    <div className="rail__foot">
      <div className="rail__who" title={name}>
        <Avatar person={splitName(user.displayName, user.email)} size="md" />
        <span className="sr-only">{name}</span>
      </div>
      <button type="button" className="rail__link rail__logout" onClick={logout.onLogout} disabled={logout.pending}>
        <Icon name="logout" size={22} />
        <span className="rail__label">{logout.pending ? t('session.loggingOut') : t('session.logout')}</span>
      </button>
    </div>
  );
}

/** Rota değişince (ve ilk açılışta) yatay raydaki etkin öğeyi görünür alana kaydırır; dikey rayda bir şey yapmaz. */
function useActiveRailItemInView(rail: HTMLElement | null) {
  const { pathname } = useLocation();
  const first = useRef(true);
  useLayoutEffect(() => {
    const active = rail?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!rail || !active) return;
    const r = rail.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    const left = railScrollTarget(
      { scrollLeft: rail.scrollLeft, clientWidth: rail.clientWidth, scrollWidth: rail.scrollWidth },
      { left: a.left - r.left + rail.scrollLeft, width: a.width },
    );
    // ilk açılışta anlık; sonraki rota değişimlerinde (azaltılmış hareket yoksa) yumuşak
    const smooth = !first.current && !prefersReducedMotion();
    first.current = false;
    if (left !== null) rail.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
  }, [rail, pathname]);
}

/**
 * Antet yüksekliği sabit değil (uzun bağlamda ipucu tablette ikinci satıra iner; telefonda hücreler sarar). Yapışkan
 * tablo başlığı ve yan panel antedin gerçek alt kenarında durur: --sticky-top ölçülüp köke yazılır (CSSOM).
 */
function useStickyTop(bar: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!bar) return;
    const root = document.documentElement;
    const measure = () => {
      const top = parseFloat(getComputedStyle(bar).top) || 0;
      const h = Math.round(bar.getBoundingClientRect().height);
      root.style.setProperty('--sticky-top', `${Math.round(top) + h}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--sticky-top');
    };
  }, [bar]);
}

/**
 * ≥1025'te antet tek satıra sığmazsa (ör. 1025–1100 tablet yatayı, kullanıcı rolünün "Salt okunur" notu) ipucu ikinci
 * satıra iner: `data-fold`. Karar hep tek satır durumunda ölçülerek verilir (katla → ölç → gerekirse katla, aynı karede),
 * bu yüzden salınım olmaz. Yalnız genişlik ya da antet içeriği değişince yeniden ölçülür.
 */
function useTitleFold(bar: HTMLElement | null, hint: boolean) {
  useLayoutEffect(() => {
    if (!bar) return;
    const wide = window.matchMedia('(min-width: 1025px)');
    const evaluate = () => {
      delete bar.dataset.fold;
      if (!wide.matches || !hint) return;
      // akıştaki hücrelerin en sağı (açılır menüler gibi konumlu öğeler sayılmaz; yuva display: contents)
      let contentRight = 0;
      for (const c of bar.querySelectorAll<HTMLElement>(':scope > *, :scope > .title-block__slot > *')) {
        const cs = getComputedStyle(c);
        if (cs.display === 'none' || cs.display === 'contents' || cs.position === 'absolute' || cs.position === 'fixed') continue;
        contentRight = Math.max(contentRight, c.getBoundingClientRect().right);
      }
      if (foldTitleBlock({ wide: true, hint, barRight: bar.getBoundingClientRect().right, contentRight })) bar.dataset.fold = '1';
    };
    evaluate();
    let lastW = bar.clientWidth;
    const ro = new ResizeObserver(() => {
      if (bar.clientWidth === lastW) return; // katlama yalnız yüksekliği değiştirir
      lastW = bar.clientWidth;
      evaluate();
    });
    ro.observe(bar);
    const mo = new MutationObserver(evaluate);
    mo.observe(bar, { childList: true, subtree: true, characterData: true });
    wide.addEventListener('change', evaluate);
    return () => {
      ro.disconnect();
      mo.disconnect();
      wide.removeEventListener('change', evaluate);
      delete bar.dataset.fold;
    };
  }, [bar, hint]);
}

// --- Tam ekran çalışma (docs/superpowers/specs/2026-12-09-tam-ekran-design.md) ---

type KeyboardLock = { lock?: (codes: string[]) => Promise<void>; unlock?: () => void };
const keyboardApi = (): KeyboardLock | undefined => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
const prefStore = (): Storage | null => {
  // nosemgrep: localstorage-erisimi — yalnız tam ekran tercihi ('1'/'0', fullscreenModel.FULLSCREEN_KEY); maaş/maliyet verisi değil
  try { return window.localStorage; } catch { return null; }
};

/**
 * Tercih (açık/kapalı) tarayıcıda hatırlanır; yalnız çalışma ekranında uygulanır (active). Tarayıcının kendi tam ekranı
 * yalnız Esc'i sayfaya bırakabilen tarayıcıda (Keyboard Lock: Chrome, Edge) istenir: Safari ve Firefox tam ekranda Esc'i
 * kendileri yutar (yüzde taslağını geri alma, menü kapatma Esc'i çalışmazdı); orada yalnız uygulama içi gizleme olur.
 * Tarayıcı tam ekranından tarayıcının yoluyla (uzun Esc, F11) çıkılırsa uygulama içi tam ekran da kapanır.
 * Esc: açık pencere/bilgi kartı yoksa, odak yazı alanında değilse ve Esc'i başka öğe kullanmadıysa çıkar. Karar olay
 * bittikten sonra verilir (setTimeout): sonradan çalışan ve Esc'i kullanan dinleyiciler de sayılır.
 */
function useFullscreen(pathname: string) {
  const [on, setOn] = useState(() => readFullscreenPref(prefStore()));
  const browserFs = useRef(false);
  const active = on && isWorkScreen(pathname);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; } // açılışta depoya yazılmaz; yalnız değişince
    writeFullscreenPref(prefStore(), on);
  }, [on]);

  // Her giriş/çıkış kuşağı artırır: geç sonuçlanan requestFullscreen/lock eski kuşaksa geri alınır (çift tıklama,
  // tarayıcı animasyonu sırasında Esc ya da çalışma ekranından ayrılma)
  const gen = useRef(0);
  /** Tarayıcı tam ekranını ve Esc kilidini bırakır; uygulama içi tercihe dokunmaz. */
  const release = useCallback(() => {
    gen.current += 1;
    keyboardApi()?.unlock?.();
    if (browserFs.current) {
      browserFs.current = false;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    }
  }, []);

  const enter = useCallback(() => {
    setOn(true);
    const el = document.documentElement;
    const kb = keyboardApi();
    if (document.fullscreenElement || typeof el.requestFullscreen !== 'function' || typeof kb?.lock !== 'function') return;
    const my = ++gen.current;
    try {
      const p = el.requestFullscreen() as Promise<void> | undefined;
      if (!p || typeof p.then !== 'function') return;
      p.then(() => {
        if (gen.current !== my) {
          // istek sonuçlanmadan çıkıldı: açılan tarayıcı tam ekranını geri kapat, Esc kilitlenmez
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
          return;
        }
        browserFs.current = true;
        kb.lock!(['Escape']).then(() => {
          if (gen.current !== my) kb.unlock?.(); // kilit, çıkıştan sonra oturdu
        }, () => {
          if (gen.current !== my) return;
          // Esc sayfaya bırakılamadı: tarayıcı tam ekranından geri çık, uygulama içi tam ekran sürer
          browserFs.current = false;
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        });
      }, () => { /* reddedildi: yalnız uygulama içi */ });
    } catch { /* desteklenmiyor: yalnız uygulama içi */ }
  }, []);

  const exit = useCallback(() => {
    setOn(false);
    release();
  }, [release]);

  // Çalışma ekranından ayrılınca (geri düğmesi, bağlantı, yönlendirme) tarayıcı tam ekranı ve Esc kilidi bırakılır:
  // orada çıkış düğmesi yok. Tercih sürer; dönünce uygulama içi tam ekran geri gelir. Kabuk kalkınca da bırakılır.
  const onWork = isWorkScreen(pathname);
  useEffect(() => { if (!onWork) release(); }, [onWork, release]);
  useEffect(() => release, [release]);

  useEffect(() => {
    const onChange = () => {
      if (!browserFs.current || document.fullscreenElement) return;
      browserFs.current = false;
      keyboardApi()?.unlock?.();
      setOn(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const editableTarget = isEditableTarget(e.target);
      const overlayOpen = document.querySelector(OVERLAY_SELECTOR) !== null;
      window.setTimeout(() => {
        if (escExitsFullscreen({ key: e.key, defaultPrevented: e.defaultPrevented, isComposing: e.isComposing, editableTarget, overlayOpen })) exit();
      }, 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, exit]);

  return { active, enter, exit };
}

function FullscreenToggle({ active, onEnter, onExit }: { active: boolean; onEnter: () => void; onExit: () => void }) {
  const label = active ? t('fullscreen.exit') : t('fullscreen.enter');
  return (
    <div className="title-block__fs">
      <button type="button" className="button button--ghost button--sm fullscreen-toggle" title={label} onClick={active ? onExit : onEnter}>
        <Icon name={active ? 'collapse' : 'expand'} size={18} />
        <span className="fullscreen-toggle__label">{label}</span>
      </button>
    </div>
  );
}

export function Shell({ children }: { children?: ReactNode }) {
  const [scopeEl, setScopeEl] = useState<HTMLElement | null>(null);
  const [mainEl, setMainEl] = useState<HTMLElement | null>(null);
  const [actionsEl, setActionsEl] = useState<HTMLElement | null>(null);
  const [railEl, setRailEl] = useState<HTMLElement | null>(null);
  const [barEl, setBarEl] = useState<HTMLElement | null>(null);
  const [counts, setCounts] = useState<SlotCounts>(EMPTY_SLOTS);
  const [stack, setStack] = useState<ReturnType<typeof pushScenario>>([]);
  const guardRef = useRef<LeaveGuard | null>(null);
  const [api] = useState<Omit<ShellApi, 'slots'>>(() => ({
    guardLeave: (g) => {
      guardRef.current = g;
      return () => { if (guardRef.current === g) guardRef.current = null; };
    },
    leaveGuard: () => guardRef.current,
    claim: (name) => {
      setCounts((c) => adjustSlot(c, name, 1));
      return () => setCounts((c) => adjustSlot(c, name, -1));
    },
    enterScenario: (id, ref) => {
      setStack((s) => pushScenario(s, id, ref));
      return () => setStack((s) => popScenario(s, id));
    },
  }));
  const scenario = currentScenario(stack);
  const { isAdmin, allDepartments } = useSession();
  const { pathname } = useLocation();
  const hint = barHint(pathname, scenario, isAdmin);
  const fs = useFullscreen(pathname);
  const title = documentTitle(pathname, scenario);
  useEffect(() => { document.title = title; }, [title]);
  useActiveRailItemInView(railEl);
  useStickyTop(barEl);
  // tam ekranda ipucu gizli: katlama ölçümü yapılmaz (giriş/çıkışta ResizeObserver içinde katlama döngüsü olmasın)
  useTitleFold(barEl, counts.main === 0 && hint !== '' && !fs.active);
  const value = { ...api, slots: { scope: scopeEl, main: mainEl, actions: actionsEl } };

  return (
    <ShellContext.Provider value={value}>
      <a className="skip-link" href="#main">{t('app.skipToContent')}</a>
      <div className="shell" data-context={scenario ? 'scenario' : 'live'} data-fullscreen={fs.active ? '1' : undefined}>
        <nav className="rail" aria-label={t('nav.label')} ref={setRailEl}>
          <div className="rail__mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square">
              <rect x="11" y="4" width="10" height="7" />
              <rect x="3" y="21" width="10" height="7" />
              <rect x="19" y="21" width="10" height="7" />
              <path d="M16 11v5H8v5M16 16h8v5" />
            </svg>
          </div>
          <ul className="rail__list">
            {mainNav(allDepartments).map((i) => <RailLink key={i.to} item={i} />)}
          </ul>
          <p className="rail__group">{t('nav.yonetim')}</p>
          <ul className="rail__list rail__list--manage" aria-label={t('nav.yonetim')}>
            {manageNav(isAdmin).map((i) => <RailLink key={i.to} item={i} />)}
          </ul>
          <RailFoot />
        </nav>
        <header
          ref={setBarEl}
          className="title-block"
          aria-label={t('scenarioBar.label')}
          data-main={counts.main > 0 ? 'screen' : hint !== '' ? 'hint' : 'none'}
          data-scope={counts.scope > 0 ? '1' : '0'}
        >
          <ContextCell scenario={scenario} />
          <div className="title-block__slot" ref={setScopeEl} />
          {/* ipucu boşsa (ör. içe aktarma) boş öğe çizilmez: tablette ikinci satırda boş şerit ve çift çizgi kalmazdı */}
          {counts.main === 0 && hint !== '' && (
            <div className="title-block__main"><p className="title-block__hint">{hint}</p></div>
          )}
          <div className="title-block__main" ref={setMainEl} hidden={counts.main === 0} />
          <div
            className="title-block__actions"
            ref={setActionsEl}
            role="group"
            aria-label={t('scenarioBar.actions')}
            hidden={counts.actions === 0}
          />
          {isWorkScreen(pathname) && <FullscreenToggle active={fs.active} onEnter={fs.enter} onExit={fs.exit} />}
          <SessionCell />
        </header>
        <main id="main" className="main" tabIndex={-1}>
          {children ?? <Outlet />}
        </main>
      </div>
    </ShellContext.Provider>
  );
}
