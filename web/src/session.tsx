// Oturum: GET /api/auth/me → { user, csrf }. CSRF belirteci yalnız bellekte; react-query önbelleği bellekte
// (kalıcı depolama yok).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ApiError, api, setCsrf, setUnauthorizedHandler, LOGIN_PATH } from './api.ts';

export type Role = 'admin' | 'user';

/** Sunucudaki `AuthUser` (server/src/auth/session.ts) ile aynı biçim. */
export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  /** Departman kapsamı (sunucu: server/src/scope.ts). Yönetici her zaman tümü. */
  scope?: { all: true } | { all: false; departmentIds: string[] };
}

export interface MeResponse {
  user: AuthUser;
  csrf: string;
}

export interface Session {
  user: AuthUser | null;
  isAdmin: boolean;
  /** Tüm departmanları görüyor mu (yönetici ya da kapsamı tüm departmanlar). Bütçe ve Excel dışa aktarmaları buna bağlı. */
  allDepartments: boolean;
  csrf: string;
}

export const ME_KEY = ['auth', 'me'] as const;

const SessionContext = createContext<Session>({ user: null, isAdmin: false, allDepartments: true, csrf: '' });

/** Oturum yoklaması. 401 → null (hata değil). */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<MeResponse | null> => {
      try {
        return await api.probe<MeResponse>('/api/auth/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

/**
 * Oturum ister: yoksa /giris'e yönlendirir. Yüklenirken `loading`, sunucuya ulaşılamazsa `failed` gösterir.
 */
export function RequireSession({ children, loading, failed }: { children: ReactNode; loading: ReactNode; failed: (retry: () => void) => ReactNode }) {
  const me = useMe();
  const qc = useQueryClient();
  const location = useLocation();

  useEffect(() => {
    // Oturum sırasında herhangi bir istek 401 alırsa: önbellek boşaltılır (maaş verisi bellekte kalmaz), giriş sayfası.
    setUnauthorizedHandler(() => {
      qc.clear();
      setCsrf('');
      if (window.location.pathname !== LOGIN_PATH) window.location.assign(LOGIN_PATH);
    });
  }, [qc]);

  const data = me.data;
  if (me.isPending) return <>{loading}</>;
  if (me.isError) return <>{failed(() => void me.refetch())}</>;
  if (!data) return <Navigate to={LOGIN_PATH} replace state={{ from: location.pathname }} />;
  // Alt bileşenlerin ilk etkilerindeki yazma istekleri belirteci hazır bulsun diye çizimde ayarlanır (eşgüçlü).
  setCsrf(data.csrf);
  const value: Session = { user: data.user, isAdmin: data.user.role === 'admin', allDepartments: data.user.scope?.all !== false, csrf: data.csrf };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  return useContext(SessionContext);
}

/** Çıkış: sunucu oturumu silinir, bellek önbelleği boşaltılır, giriş sayfasına gidilir. */
export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.sendQuiet<{ ok: true }>('POST', '/api/auth/logout'),
    onSettled: () => {
      qc.clear();
      setCsrf('');
      window.location.assign(LOGIN_PATH);
    },
  });
}
