// Rotalar. /giris oturumsuz; diğerleri kabuk içinde ve oturum ister. Henüz yapılmamış ekranlar şimdilik yer tutucu.
// Sunucunun yalnız yöneticiye açtığı ekranlar (kullanıcılar, içe aktarma, denetim, ayarlar) <AdminOnly> içinde:
// kullanıcı rolü doğrudan adreste "yalnız yöneticilere açık" durumunu görür (rayda bu girişler yoktur).
// Parametreler her iki role açık (kullanıcı salt okunur görür).
import { Navigate, Route, Routes } from 'react-router';
import { Shell } from './components/Shell.tsx';
import { t } from './i18n/tr.ts';
import { AllocationPage } from './pages/AllocationPage.tsx';
import { ChartPage } from './pages/ChartPage.tsx';
import { ComparePage } from './pages/ComparePage.tsx';
import { HospitalsPage } from './pages/HospitalsPage.tsx';
import { ListPage } from './pages/ListPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { AuditPage } from './pages/admin/AuditPage.tsx';
import { ParamsPage } from './pages/admin/ParamsPage.tsx';
import { SettingsPage } from './pages/admin/SettingsPage.tsx';
import { UsersPage } from './pages/admin/UsersPage.tsx';
import { ImportPage } from './pages/admin/ImportPage.tsx';
import { AdminOnly, NotFound } from './pages/Placeholder.tsx';
import { ScenariosPage } from './pages/ScenariosPage.tsx';
import { RequireSession, useSession } from './session.tsx';

function Boot() {
  return (
    <div className="boot" role="status">
      <span className="boot__mark" aria-hidden="true" />
      <span>{t('app.loading')}</span>
    </div>
  );
}

function BootFailed({ retry }: { retry: () => void }) {
  return (
    <div className="boot">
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
        <Route path="hastaneler" element={<HospitalsPage />} />
        <Route path="dagitim" element={<AllocationPage />} />
        <Route path="senaryolar" element={<ScenariosPage />} />
        <Route path="senaryolar/karsilastir" element={<ComparePage />} />
        <Route path="yonetim">
          <Route index element={<ManageIndex />} />
          <Route path="kullanicilar" element={<AdminOnly><UsersPage /></AdminOnly>} />
          <Route path="parametreler" element={<ParamsPage />} />
          <Route path="ice-aktar" element={<AdminOnly><ImportPage /></AdminOnly>} />
          <Route path="denetim" element={<AdminOnly><AuditPage /></AdminOnly>} />
          <Route path="ayarlar" element={<AdminOnly><SettingsPage /></AdminOnly>} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
