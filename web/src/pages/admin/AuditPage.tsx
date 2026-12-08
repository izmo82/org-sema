// /yonetim/denetim (yalnız yönetici; App.tsx korur): denetim kaydı. Sütunlar: zaman, kişi, işlem, kaynak. Süzgeç:
// kişi (adıyla; kullanıcılar + Sistem), işlem, tarih aralığı (İstanbul günü); sayfalama imleçle ("Daha eski kayıtları yükle").
// İşlem adları ve "Kaynak" özeti admin/auditModel.ts'ten (testli): ayrıntıdan yalnız beyaz listedeki alanlar okunur,
// ücret/tutar/maliyet anahtarları atılır, ham JSON gösterilmez. Süzgeç yalnız bellekte (URL'ye değer yazılmaz).
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import {
  EMPTY_AUDIT_FILTER, actionLabel, actionOptions, actorDisplay, auditSearch, auditSource, auditTime, canClearFilter, personOptions,
  type AuditFilter, type AuditItem,
} from '../../admin/auditModel.ts';
import { api, describeError } from '../../api.ts';
import { BreakText, DayInput, EmailText, Empty, Select, Skeleton, TableWrap } from '../../components/Data.tsx';
import { Icon } from '../../components/Icon.tsx';
import { BarScope } from '../../components/Shell.tsx';
import { fmt } from '../../format.ts';
import { t } from '../../i18n/tr.ts';
import { USERS_KEY, type UserRow } from './UsersPage.tsx';

interface AuditPage { items: AuditItem[]; nextCursor: string | null }

export function AuditPage() {
  const id = useId();
  const [filter, setFilter] = useState<AuditFilter>(EMPTY_AUDIT_FILTER);
  // tarih alanları: yazılan (geçersiz olabilir) ve uygulanan ayrı; geçersiz/ters aralık sorguya gitmez
  const [days, setDays] = useState({ from: '', to: '', fromBad: false, toBad: false });
  const [open, setOpen] = useState(false);
  const users = useQuery({ queryKey: USERS_KEY, queryFn: () => api.get<UserRow[]>('/api/users') });

  const orderBad = days.from !== '' && days.to !== '' && days.to < days.from;
  const applied: AuditFilter = { ...filter, from: days.fromBad || orderBad ? '' : days.from, to: days.toBad || orderBad ? '' : days.to };

  const log = useInfiniteQuery({
    queryKey: ['audit', applied],
    queryFn: ({ pageParam }) => api.get<AuditPage>(`/api/audit${auditSearch(applied, pageParam)}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = log.data?.pages.flatMap((p) => p.items) ?? [];
  const active = [applied.actorId, applied.action, applied.from, applied.to].filter(Boolean).length;
  const people = personOptions(users.data ?? []);
  const clearable = canClearFilter({ ...filter, from: days.from, to: days.to }, days);

  const clear = () => {
    setFilter(EMPTY_AUDIT_FILTER);
    setDays({ from: '', to: '', fromBad: false, toBad: false });
  };

  return (
    <div className="page page--admin page--audit">
      <header className="page-head admin-head">
        <h1 className="page-title">{t('page.denetim')}</h1>
      </header>
      <p className="page-lead admin-lead">{t('audit.lead')}</p>
      {log.data && <BarScope>{t('audit.shown', { n: fmt.count(items.length) })}</BarScope>}

      <button
        type="button"
        className="button button--secondary button--sm audit-filter-toggle"
        aria-expanded={open}
        aria-controls={`${id}-filter`}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="filter" size={16} />
        {active ? t('audit.filter.toggleCount', { n: active }) : t('audit.filter.toggle')}
      </button>
      <div id={`${id}-filter`} className="audit-filter" data-open={open ? '' : undefined} role="group" aria-label={t('audit.filter.label')}>
        <div className="field">
          <label htmlFor={`${id}-actor`} className="field__label">{t('audit.filter.actor')}</label>
          <Select id={`${id}-actor`} value={filter.actorId} onChange={(e) => setFilter((f) => ({ ...f, actorId: e.target.value }))}>
            <option value="">{t('audit.filter.all')}</option>
            <option value="system">{t('audit.system')}</option>
            {people.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-action`} className="field__label">{t('audit.filter.action')}</label>
          <Select id={`${id}-action`} value={filter.action} onChange={(e) => setFilter((f) => ({ ...f, action: e.target.value }))}>
            <option value="">{t('audit.filter.all')}</option>
            {actionOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-from`} className="field__label">{t('audit.filter.from')}</label>
          <DayInput
            id={`${id}-from`}
            value={days.from}
            aria-invalid={days.fromBad || undefined}
            aria-describedby={days.fromBad ? `${id}-from-err` : undefined}
            onChange={(iso) => setDays((d) => ({ ...d, from: iso, fromBad: false }))}
            onBlur={(e) => { const typed = e.currentTarget.value.trim() !== ''; setDays((d) => ({ ...d, fromBad: typed && d.from === '' })); }}
          />
          {days.fromBad && <p id={`${id}-from-err`} className="field-error" role="alert">{t('audit.filter.dateInvalid')}</p>}
        </div>
        <div className="field">
          <label htmlFor={`${id}-to`} className="field__label">{t('audit.filter.to')}</label>
          <DayInput
            id={`${id}-to`}
            value={days.to}
            aria-invalid={days.toBad || orderBad || undefined}
            aria-describedby={days.toBad || orderBad ? `${id}-to-err` : undefined}
            onChange={(iso) => setDays((d) => ({ ...d, to: iso, toBad: false }))}
            onBlur={(e) => { const typed = e.currentTarget.value.trim() !== ''; setDays((d) => ({ ...d, toBad: typed && d.to === '' })); }}
          />
          {(days.toBad || orderBad) && (
            <p id={`${id}-to-err`} className="field-error" role="alert">{t(days.toBad ? 'audit.filter.dateInvalid' : 'audit.filter.dateOrder')}</p>
          )}
        </div>
        <div className="audit-filter__clear">
          <button type="button" className="button button--ghost button--sm" onClick={clear} disabled={!clearable}>
            {t('audit.filter.clear')}
          </button>
        </div>
      </div>

      {log.error && !log.data ? (
        <div className="admin-state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(log.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={() => { void log.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : log.isPending ? (
        <Skeleton rows={6} />
      ) : items.length === 0 ? (
        <Empty title={t('audit.emptyTitle')}><p>{t('audit.emptyBody')}</p></Empty>
      ) : (
        <>
          <TableWrap label={t('audit.tableLabel')}>
            <AuditTable items={items} />
          </TableWrap>
          <div className="audit-more">
            {log.hasNextPage ? (
              <button type="button" className="button button--secondary" onClick={() => { void log.fetchNextPage(); }} disabled={log.isFetchingNextPage}>
                {log.isFetchingNextPage ? t('audit.loadingMore') : t('audit.more')}
              </button>
            ) : <p className="muted">{t('audit.end')}</p>}
            {log.error && <p className="field-error" role="alert">{describeError(log.error)}</p>}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Denetim tablosu. Açık ARIA rolleri (table/rowgroup/row/columnheader/cell): telefonda satırlar yığılırken (CSS display)
 * tarayıcı tablo anlamını düşürse de ekran okuyucu tabloyu ve sütun adlarını duyar.
 */
export function AuditTable({ items }: { items: readonly AuditItem[] }) {
  return (
    <table className="table audit-table" role="table" aria-label={t('audit.tableLabel')}>
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader">{t('audit.col.at')}</th>
          <th scope="col" role="columnheader">{t('audit.col.actor')}</th>
          <th scope="col" role="columnheader">{t('audit.col.action')}</th>
          <th scope="col" role="columnheader">{t('audit.col.source')}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {items.map((i) => {
          const who = actorDisplay(i);
          return (
            <tr key={i.id} role="row">
              <td role="cell" className="audit-table__at"><time dateTime={i.at}>{auditTime(i.at)}</time></td>
              <td role="cell" className={i.actorEmail ? 'audit-table__actor' : 'audit-table__actor muted'}>
                <span className="audit-table__name">{i.actorEmail && !who.email ? <EmailText email={who.name} /> : who.name}</span>
                {who.email && <span className="audit-table__email" title={who.email}><EmailText email={who.email} /></span>}
              </td>
              <td role="cell" className="audit-table__action">{actionLabel(i.action)}</td>
              <td role="cell" className="audit-table__source"><BreakText text={auditSource(i)} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
