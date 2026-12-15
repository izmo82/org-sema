// Rotalar. /giris oturumsuz; diğerleri kabuk içinde ve oturum ister. Henüz yapılmamış ekranlar şimdilik yer tutucu.
// Sunucunun yalnız yöneticiye açtığı ekranlar (kullanıcılar, içe aktarma, denetim, ayarlar, yedekleme) <AdminOnly> içinde:
// kullanıcı rolü doğrudan adreste "yalnız yöneticilere açık" durumunu görür (rayda bu girişler yoktur).
// Parametreler her iki role açık (kullanıcı salt okunur görür).
import { lazy, Suspense, type ComponentType } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { Shell } from './components/Shell.tsx';
import { t } from './i18n/tr.ts';
import { LoginPage } from './pages/LoginPage.tsx';
import { AdminOnly, AllDepartmentsOnly, NotFound } from './pages/Placeholder.tsx';
import { RequireSession, useSession } from './session.tsx';

/**
 * Ekranlar ayrı paket parçalarında (giriş parçası küçük kalır, ilk boyama hızlı): ekran ilk açılışta yüklenir, bu sırada
 * ana alanda yükleniyor durumu görünür. Parça yüklenemezse (ağ kopukluğu, yeni sürüm) ağ hatası ve "Yeniden dene"
 * görünür; yeniden deneme sayfayı yeniler.
 */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  const Lazy = lazy<ComponentType>(() => load().then(
    (m) => ({ default: m[name] }),
    () => ({ default: () => <BootFailed page retry={() => window.location.reload()} /> }),
  ));
  return function Page() {
    return <Suspense fallback={<Boot page />}><Lazy /></Suspense>;
  };
}

const ChartPage = page(() => import('./pages/ChartPage.tsx'), 'ChartPage');
const ListPage = page(() => import('./pages/ListPage.tsx'), 'ListPage');
const HospitalsPage = page(() => import('./pages/HospitalsPage.tsx'), 'HospitalsPage');
const HospitalSummaryPage = page(() => import('./pages/HospitalSummaryPage.tsx'), 'HospitalSummaryPage');
const AllocationPage = page(() => import('./pages/AllocationPage.tsx'), 'AllocationPage');
const BudgetPage = page(() => import('./pages/BudgetPage.tsx'), 'BudgetPage');
const ScenariosPage = page(() => import('./pages/ScenariosPage.tsx'), 'ScenariosPage');
const ExitsPage = page(() => import('./pages/ExitsPage.tsx'), 'ExitsPage');
const ComparePage = page(() => import('./pages/ComparePage.tsx'), 'ComparePage');
const UsersPage = page(() => import('./pages/admin/UsersPage.tsx'), 'UsersPage');
const ParamsPage = page(() => import('./pages/admin/ParamsPage.tsx'), 'ParamsPage');
const ExitParamsPage = page(() => import('./pages/admin/ExitParamsPage.tsx'), 'ExitParamsPage');
const LeavePage = page(() => import('./pages/admin/LeavePage.tsx'), 'LeavePage');
const ImportPage = page(() => import('./pages/admin/ImportPage.tsx'), 'ImportPage');
const AuditPage = page(() => import('./pages/admin/AuditPage.tsx'), 'AuditPage');
const SettingsPage = page(() => import('./pages/admin/SettingsPage.tsx'), 'SettingsPage');
const BackupPage = page(() => import('./pages/admin/BackupPage.tsx'), 'BackupPage');

function Boot({ page = false }: { page?: boolean }) {
  return (
    <div className={page ? 'boot boot--page' : 'boot'} role="status">
      <span className="boot__mark" aria-hidden="true" />
      <span>{t('app.loading')}</span>
    </div>
  );
}

/** `page`: ana alanın içinde (ray ve başlık yerinde); tam ekran yüksekliği kullanılmaz (Task 17 fix round 1, M8). */
function BootFailed({ retry, page = false }: { retry: () => void; page?: boolean }) {
  return (
    <div className={page ? 'boot boot--page' : 'boot'}>
      <p className="boot__error" role="alert">{t('err.network')}</p>
      <button type="button" className="button button--secondary" onClick={retry}>{t('action.retry')}</button>
    </div>
  );
}

/** /yonetim: rolün raydaki ilk yönetim girişi (yönetici Kullanıcılar, kullanıcı Parametreler). */
function ManageIndex() {
  const { isAdmin } = useSession();
  return <Navigate to={isAdmin ? '/yonetim/kullanicilar' : '/yonetim/parametreler'} replace />;
}

export function App() {
  return (
    <Routes>
      <Route path="/giris" element={<LoginPage />} />
      <Route
        element={(
          <RequireSession loading={<Boot />} failed={(retry) => <BootFailed retry={retry} />}>
            <Shell />
          </RequireSession>
        )}
      >
        <Route index element={<Navigate to="/sema" replace />} />
        <Route path="sema" element={<ChartPage />} />
        <Route path="liste" element={<ListPage />} />
        <Route path="hastane-ozeti" element={<HospitalSummaryPage />} />
        <Route path="hastaneler" element={<HospitalsPage />} />
        <Route path="dagitim" element={<AllocationPage />} />
        <Route path="butce" element={<AllDepartmentsOnly><BudgetPage /></AllDepartmentsOnly>} />
        <Route path="senaryolar" element={<ScenariosPage />} />
        <Route path="senaryolar/karsilastir" element={<ComparePage />} />
        <Route path="cikislar" element={<ExitsPage />} />
        <Route path="yonetim">
          <Route index element={<ManageIndex />} />
          <Route path="kullanicilar" element={<AdminOnly><UsersPage /></AdminOnly>} />
          <Route path="parametreler" element={<ParamsPage />} />
          <Route path="cikis-haklari" element={<ExitParamsPage />} />
          <Route path="izinler" element={<LeavePage />} />
          <Route path="ice-aktar" element={<AdminOnly><ImportPage /></AdminOnly>} />
          <Route path="denetim" element={<AdminOnly><AuditPage /></AdminOnly>} />
          <Route path="ayarlar" element={<AdminOnly><SettingsPage /></AdminOnly>} />
          <Route path="yedekleme" element={<AdminOnly><BackupPage /></AdminOnly>} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
