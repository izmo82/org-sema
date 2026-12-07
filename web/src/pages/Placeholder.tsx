// Sonraki görevlerin (Task 10–15) dolduracağı ekranlar için yer tutucu: kabuk içinde başlık ve kısa not.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { t, type TrKey } from '../i18n/tr.ts';

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <h1 className="page-title">{title}</h1>
      {children && <div className="page-head__tools">{children}</div>}
    </header>
  );
}

export function Placeholder({ title, canvas = false }: { title: TrKey; canvas?: boolean }) {
  return (
    <div className={canvas ? 'page page--canvas' : 'page'}>
      <PageHeader title={t(title)} />
      <p className="placeholder-note">{t('page.placeholder')}</p>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="page">
      <PageHeader title={t('page.notFound')} />
      <p className="page-lead">{t('page.notFoundBody')}</p>
      <Link to="/sema" className="button button--secondary">
        <Icon name="arrowLeft" size={18} />
        {t('page.backToChart')}
      </Link>
    </div>
  );
}
