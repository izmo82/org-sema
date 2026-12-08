// Değişiklik listesi: senaryonun işlemleri sırayla, insan diliyle ("Ayşe K. · Ağ Birimi → Sistem Birimi"). Sağ panel
// (Panel ilkesi): ≥1280 px'te şemayı iter, daha darda üstüne açılır. Satıra tıklayınca şemada o düğüme gidilir;
// yönetici taslakta her satırı geri alabilir. Onay çakışmasında (409) uygulanamayan satırlar kırmızı ve nedeni yazılı.
// Satır metninde tutar yok (maliyet yalnız şeritte ve kartlarda).
import type { OpError, OpResult, OrgState, ScenarioOp } from '@os/domain';
import { useMemo } from 'react';
import { opErrorMessage } from '../api.ts';
import { Panel } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { t } from '../i18n/tr.ts';
import { describeOps } from './model.ts';

export function ChangeList({ live, ops, results, conflicts, pending, canEdit, onUndo, onShow, onClose }: {
  live: OrgState;
  ops: readonly ScenarioOp[];
  results: readonly OpResult[];
  conflicts: Readonly<Record<string, OpError>>;
  pending: ReadonlySet<string>;
  canEdit: boolean;
  onUndo: (opId: string) => void;
  onShow: (nodeId: string) => void;
  onClose: () => void;
}) {
  const rows = useMemo(() => describeOps(live, ops), [live, ops]);
  const byOp = useMemo(() => new Map(results.map((r) => [r.opId, r])), [results]);
  const conflictCount = Object.keys(conflicts).length;

  return (
    <Panel title={t('changes.title')} onClose={onClose} className="panel--changes">
      <p className="changes__count">{t('changes.count', { n: rows.length })}</p>
      {conflictCount > 0 && (
        <div className="notice notice--danger" role="alert">
          <Icon name="alert" className="notice__icon" />
          <p>{t('changes.conflictsNotice', { n: conflictCount })}</p>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="changes__empty">
          <p className="changes__empty-title">{t('changes.empty')}</p>
          <p className="field-hint">{canEdit ? t('changes.emptyHint') : t('changes.emptyHintUser')}</p>
        </div>
      ) : (
        <ol className="changes" aria-label={t('changes.listLabel')}>
          {rows.map((row, i) => {
            const res = byOp.get(row.opId);
            const conflict = conflicts[row.opId];
            const error: OpError | undefined = conflict ?? (res && !res.ok ? res.error : undefined);
            const isPending = pending.has(row.opId);
            const warn = res?.ok && res.warning;
            const cls = ['change', error && 'change--error', isPending && 'is-pending'].filter(Boolean).join(' ');
            return (
              <li key={row.opId} className={cls}>
                <span className="change__n num" aria-hidden="true">{i + 1}</span>
                <button
                  type="button"
                  className="change__text"
                  disabled={!row.focus}
                  aria-label={t('changes.show', { text: row.text })}
                  onClick={() => row.focus && onShow(row.focus)}
                >
                  {row.text}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    className="icon-button icon-button--sm change__undo"
                    aria-label={t('changes.undoLabel', { text: row.text })}
                    title={t('changes.undo')}
                    disabled={isPending}
                    onClick={() => onUndo(row.opId)}
                  >
                    <Icon name="undo" size={16} />
                  </button>
                )}
                {(error || isPending || warn) && (
                  <p className="change__status">
                    {error ? (
                      <>
                        <span className="change__badge change__badge--error">{conflict ? t('changes.conflict') : t('changes.error')}</span>
                        {opErrorMessage(error)}
                      </>
                    ) : isPending ? (
                      <span className="change__badge">{t('changes.saving')}</span>
                    ) : (
                      <>
                        <span className="change__badge change__badge--warning">{t('changes.warning')}</span>
                        {t('opWarn.effortKept')}
                      </>
                    )}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
