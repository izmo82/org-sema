// Uygulama kabuğu: solda bordo dar ray (ikon + etiket), üstte senaryo çubuğu yuvası (pafta başlık bloğu),
// altında içerik. Etkin ray öğesi zemin rengine "kesilir" ve sayfaya bağlanır.
// Tüm girişler her iki role de görünür (kullanıcı her şeyi salt okunur görür); yazma denetimleri ekranlarda gizlenir.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet } from 'react-router';
import { t, type TrKey } from '../i18n/tr.ts';
import { useLogout, useSession } from '../session.tsx';
import { Avatar } from './Avatar.tsx';
import { Icon, type IconName } from './Icon.tsx';

interface NavItem { to: string; label: TrKey; icon: IconName }

export const MAIN_NAV: readonly NavItem[] = [
  { to: '/sema', label: 'nav.sema', icon: 'chart' },
  { to: '/liste', label: 'nav.liste', icon: 'list' },
  { to: '/hastaneler', label: 'nav.hastaneler', icon: 'hospital' },
  { to: '/dagitim', label: 'nav.dagitim', icon: 'distribute' },
  { to: '/senaryolar', label: 'nav.senaryolar', icon: 'scenarios' },
];

export const MANAGE_NAV: readonly NavItem[] = [
  { to: '/yonetim/kullanicilar', label: 'nav.kullanicilar', icon: 'users' },
  { to: '/yonetim/parametreler', label: 'nav.parametreler', icon: 'sliders' },
  { to: '/yonetim/ice-aktar', label: 'nav.iceAktar', icon: 'import' },
  { to: '/yonetim/denetim', label: 'nav.denetim', icon: 'audit' },
];

// --- Senaryo çubuğu yuvası: ekranlar (Task 11+) kendi başlık bloğunu buraya koyar ---

interface BarSlot { el: HTMLElement | null; claim: () => () => void }
const BarContext = createContext<BarSlot>({ el: null, claim: () => () => {} });

/**
 * Ekranın kendi senaryo çubuğu içeriği: kabuktaki yuvaya taşınır (portal). Bağlıyken varsayılan
 * "Canlı yapı" bloğu gizlenir; ayrılınca geri gelir.
 */
export function ScenarioBar({ children }: { children: ReactNode }) {
  const { el, claim } = useContext(BarContext);
  useEffect(() => claim(), [claim]);
  return el ? createPortal(children, el) : null;
}

/** Başlık bloğu hücresi: küçük alan adı + değer (pafta antetindeki gibi). */
export function TitleCell({ label, children, grow }: { label: string; children: ReactNode; grow?: boolean }) {
  return (
    <div className={grow ? 'title-cell title-cell--grow' : 'title-cell'}>
      <span className="title-cell__label">{label}</span>
      <span className="title-cell__value">{children}</span>
    </div>
  );
}

function LiveTitleBlock() {
  return (
    <>
      <TitleCell label={t('scenarioBar.label')}>
        <span className="context-mark context-mark--live" aria-hidden="true" />
        {t('scenarioBar.live')}
      </TitleCell>
      <p className="title-block__hint">{t('scenarioBar.liveHint')}</p>
    </>
  );
}

function RoleCell() {
  const { user, isAdmin } = useSession();
  if (!user) return null;
  return (
    <TitleCell label={t('session.user')}>
      {isAdmin ? t('session.role.admin') : (
        <>
          {t('session.role.user')}
          <span className="role-note">{t('scenarioBar.readOnly')}</span>
        </>
      )}
    </TitleCell>
  );
}

function RailLink({ item }: { item: NavItem }) {
  return (
    <li>
      <NavLink to={item.to} className="rail__link">
        <Icon name={item.icon} size={22} />
        <span className="rail__label">{t(item.label)}</span>
      </NavLink>
    </li>
  );
}

function splitName(displayName: string, email: string): { firstName: string; lastName: string } {
  const parts = (displayName.trim() || email.split('@')[0] || '').split(/[\s._-]+/).filter(Boolean);
  return { firstName: parts[0] ?? '', lastName: parts.length > 1 ? parts[parts.length - 1]! : '' };
}

function RailFoot() {
  const { user } = useSession();
  const logout = useLogout();
  if (!user) return null;
  const name = user.displayName.trim() || user.email;
  return (
    <div className="rail__foot">
      <div className="rail__who" title={name}>
        <Avatar person={splitName(user.displayName, user.email)} size="md" />
        <span className="sr-only">{name}</span>
      </div>
      <button type="button" className="rail__link rail__logout" onClick={() => logout.mutate()} disabled={logout.isPending}>
        <Icon name="logout" size={22} />
        <span className="rail__label">{logout.isPending ? t('session.loggingOut') : t('session.logout')}</span>
      </button>
    </div>
  );
}

export function Shell({ children }: { children?: ReactNode }) {
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const [claims, setClaims] = useState(0);
  const [slot] = useState<{ claim: () => () => void }>(() => ({
    claim: () => {
      setClaims((n) => n + 1);
      return () => setClaims((n) => n - 1);
    },
  }));
  return (
    <BarContext.Provider value={{ el: slotEl, claim: slot.claim }}>
      <a className="skip-link" href="#main">{t('app.skipToContent')}</a>
      <div className="shell">
        <nav className="rail" aria-label={t('nav.label')}>
          <div className="rail__mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square">
              <rect x="11" y="4" width="10" height="7" />
              <rect x="3" y="21" width="10" height="7" />
              <rect x="19" y="21" width="10" height="7" />
              <path d="M16 11v5H8v5M16 16h8v5" />
            </svg>
          </div>
          <ul className="rail__list">
            {MAIN_NAV.map((i) => <RailLink key={i.to} item={i} />)}
          </ul>
          <p className="rail__group">{t('nav.yonetim')}</p>
          <ul className="rail__list">
            {MANAGE_NAV.map((i) => <RailLink key={i.to} item={i} />)}
          </ul>
          <RailFoot />
        </nav>
        <header className="title-block" aria-label={t('scenarioBar.label')}>
          {claims === 0 && <div className="title-block__slot"><LiveTitleBlock /></div>}
          <div className="title-block__slot" ref={setSlotEl} hidden={claims === 0} />
          <RoleCell />
        </header>
        <main id="main" className="main" tabIndex={-1}>
          {children ?? <Outlet />}
        </main>
      </div>
    </BarContext.Provider>
  );
}
