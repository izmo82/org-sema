// Giriş: "Microsoft ile giriş" (Entra, tam sayfa yönlendirme). Geliştirme derlemesinde ayrıca e-postayla dev giriş
// (üretim derlemesinden import.meta.env.DEV ile tamamen çıkar). Entra başlangıcı/dönüşü tamamlanamazsa
// ?hata=yetkisiz|giris|entra_yok (bkz. loginError.ts).
// Görsel: insan görseli yok; yalnız çizgiyle çizilmiş örnek bir yapı paftası.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { ApiError, api, describeError, setCsrf } from '../api.ts';
import { TitleCell } from '../components/Shell.tsx';
import { Icon } from '../components/Icon.tsx';
import { t, type TrKey } from '../i18n/tr.ts';
import { devEmailError, loginErrorKey, microsoftAvailable } from '../loginError.ts';
import { ME_KEY, useMe, type MeResponse } from '../session.tsx';

const HOME = '/sema';

function MicrosoftMark() {
  return (
    <svg className="ms-mark" viewBox="0 0 21 21" width="18" height="18" aria-hidden="true" focusable="false">
      <rect x="0" y="0" width="10" height="10" fill="#f25022" />
      <rect x="11" y="0" width="10" height="10" fill="#7fba00" />
      <rect x="0" y="11" width="10" height="10" fill="#00a4ef" />
      <rect x="11" y="11" width="10" height="10" fill="#ffb900" />
    </svg>
  );
}

interface DiagramBox { x: number; y: number; w: number; label: TrKey; tone?: number; sub?: TrKey }

const ROOT: DiagramBox = { x: 250, y: 8, w: 160, label: 'login.d.root' };
const DEPTS: DiagramBox[] = [
  { x: 24, y: 104, w: 176, label: 'login.d.dept1', tone: 2 },
  { x: 242, y: 104, w: 176, label: 'login.d.dept2', tone: 1 },
  { x: 460, y: 104, w: 176, label: 'login.d.dept3', tone: 5 },
];
const UNITS: DiagramBox[] = [
  { x: 40, y: 180, w: 144, label: 'login.d.unit1', sub: 'login.d.n7' },
  { x: 40, y: 240, w: 144, label: 'login.d.unit2', sub: 'login.d.n12' },
  { x: 258, y: 180, w: 144, label: 'login.d.unit3', sub: 'login.d.n5' },
  { x: 258, y: 240, w: 144, label: 'login.d.unit4', sub: 'login.d.n9' },
  { x: 476, y: 180, w: 144, label: 'login.d.unit5', sub: 'login.d.n14' },
  { x: 476, y: 240, w: 144, label: 'login.d.unit6', sub: 'login.d.n6' },
];
const BOX_H = 44;

/** Örnek yapı paftası: kök → üç departman → altı birim; çizgiler bir kez çizilerek belirir. */
function StructureDrawing() {
  const mid = (b: DiagramBox) => b.x + b.w / 2;
  const busY = 78;
  const links: string[] = [
    `M${mid(ROOT)} ${ROOT.y + BOX_H}V${busY}`,
    `M${mid(DEPTS[0]!)} ${busY}H${mid(DEPTS[2]!)}`,
    ...DEPTS.map((d) => `M${mid(d)} ${busY}V${d.y}`),
    // departmandan birimlere: sol kenardan inen dikey omurga
    ...DEPTS.map((d, i) => {
      const spine = d.x + 8;
      const a = UNITS[i * 2]!;
      const b = UNITS[i * 2 + 1]!;
      return `M${spine} ${d.y + BOX_H}V${b.y + BOX_H / 2}M${spine} ${a.y + BOX_H / 2}H${a.x}M${spine} ${b.y + BOX_H / 2}H${b.x}`;
    }),
  ];
  const box = (b: DiagramBox, i: number, kind: 'root' | 'dept' | 'unit') => (
    <g key={`${kind}-${i}`} className={`dg-box dg-box--${kind}`} style={{ animationDelay: `${(kind === 'root' ? 0 : kind === 'dept' ? 1 : 2) * 90 + i * 30}ms` }}>
      <rect x={b.x} y={b.y} width={b.w} height={BOX_H} rx="3" />
      {b.tone && <rect className={`dg-tone tone-${b.tone}`} x={b.x} y={b.y} width={b.w} height="4" rx="1" />}
      <text x={b.x + 12} y={b.sub ? b.y + 19 : b.y + 27} className="dg-label">{t(b.label)}</text>
      {b.sub && <text x={b.x + 12} y={b.y + 35} className="dg-sub">{t(b.sub)}</text>}
    </g>
  );
  return (
    <svg className="structure-drawing" viewBox="0 0 660 292" role="img" aria-label={t('login.diagramLabel')}>
      <g className="dg-links">
        {links.map((d, i) => <path key={i} d={d} pathLength={1} style={{ animationDelay: `${120 + i * 40}ms` }} />)}
      </g>
      {box(ROOT, 0, 'root')}
      {DEPTS.map((d, i) => box(d, i, 'dept'))}
      {UNITS.map((u, i) => box(u, i, 'unit'))}
    </svg>
  );
}

function DevLogin() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const invalid = devEmailError(email);
    if (invalid) {
      setError(t(invalid));
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const me = await api.sendQuiet<MeResponse>('POST', '/api/auth/dev-login', { email });
      setCsrf(me.csrf);
      qc.setQueryData(ME_KEY, me);
      navigate(HOME, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t('login.devUnknown') : describeError(err));
      setBusy(false);
    }
  }

  return (
    <form className="dev-login" onSubmit={submit} noValidate>
      <h2 className="dev-login__title">{t('login.devTitle')}</h2>
      <p className="field-hint" id="dev-hint">{t('login.devHint')}</p>
      <label className="field">
        <span className="field__label">{t('login.email')}</span>
        <input
          ref={input}
          className="input"
          type="email"
          name="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-describedby={error ? 'dev-hint dev-error' : 'dev-hint'}
          aria-invalid={error ? true : undefined}
        />
      </label>
      {error && <p className="field-error" id="dev-error" role="alert">{error}</p>}
      <button type="submit" className="button button--secondary" aria-busy={busy || undefined}>
        {busy ? t('login.devSubmitting') : t('login.devSubmit')}
      </button>
    </form>
  );
}

export function LoginPage() {
  const me = useMe();
  const [params] = useSearchParams();
  const code = params.get('hata');
  const errKey = loginErrorKey(code);
  const msPrimary = microsoftAvailable(code);
  useEffect(() => { document.title = `${t('title.login')} · ${t('app.name')}`; }, []);

  if (me.data) return <Navigate to={HOME} replace />;

  return (
    <div className="login">
      <section className="login__sheet" aria-labelledby="login-title">
        <h1 id="login-title" className="login__title">{t('login.title')}</h1>
        <p className="login__lead">{t('login.lead')}</p>
        <figure className="login__drawing">
          <StructureDrawing />
          <figcaption className="title-block title-block--inset">
            <TitleCell label={t('login.sheetLabel')}>{t('login.sheetTitle')}</TitleCell>
            <TitleCell label={t('login.scopeLabel')}>{t('login.scope')}</TitleCell>
          </figcaption>
        </figure>
      </section>
      <section className="login__panel" aria-labelledby="signin-title">
        <div className="signin">
          <div className="signin__head">
            <h2 id="signin-title" className="signin__title">{t('login.signIn')}</h2>
            <p className="signin__lead">{t('login.microsoftHint')}</p>
          </div>
          {errKey && (
            <div className="notice notice--danger" role="alert">
              <Icon name="alert" className="notice__icon" />
              <p>{t(errKey)}</p>
            </div>
          )}
          {/* Gerçek gezinme (fetch değil). Entra yapılandırılmamışsa ikincil: yine denenebilir, ama birincil eylem gibi durmaz. */}
          <a
            className={msPrimary ? 'button button--primary button--block button--lg' : 'button button--secondary button--block button--lg'}
            href="/api/auth/entra/start"
          >
            <span className="ms-chip"><MicrosoftMark /></span>
            {t('login.microsoft')}
          </a>
          {import.meta.env.DEV && <DevLogin />}
        </div>
      </section>
    </div>
  );
}
