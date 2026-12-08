// /yonetim/ayarlar (yalnız yönetici; App.tsx korur): ayrılanların kişisel verisinin saklama süresi.
// Varsayılan kapalı (null). Açmak ya da süreyi kısaltmak kalıcı silme sonucu doğurduğu için onay ister
// (admin/settingsModel.ts, testli). API: GET/PUT /api/settings/retention { leaverPurgeDays: 30..3650 | null }.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { confirmKind, parseDays, retentionStatus } from '../../admin/settingsModel.ts';
import { api, describeError } from '../../api.ts';
import { Skeleton, Switch } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { useToast } from '../../components/Toast.tsx';
import { fmt } from '../../format.ts';
import { t } from '../../i18n/tr.ts';

interface Retention { leaverPurgeDays: number | null }
const KEY = ['settings', 'retention'] as const;
const DEFAULT_DAYS = 365;

export function SettingsPage() {
  const q = useQuery({ queryKey: KEY, queryFn: () => api.get<Retention>('/api/settings/retention') });
  return (
    <div className="page page--admin page--settings">
      <header className="page-head admin-head">
        <h1 className="page-title">{t('page.ayarlar')}</h1>
      </header>
      <p className="page-lead admin-lead">{t('settings.lead')}</p>
      {q.error ? (
        <div className="admin-state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(q.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={() => { void q.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : q.isPending ? (
        <Skeleton rows={3} />
      ) : (
        <RetentionForm key={String(q.data.leaverPurgeDays)} saved={q.data.leaverPurgeDays} />
      )}
    </div>
  );
}

function RetentionForm({ saved }: { saved: number | null }) {
  const id = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [on, setOn] = useState(saved !== null);
  const [text, setText] = useState(String(saved ?? DEFAULT_DAYS));
  const [tried, setTried] = useState(false);
  const [confirm, setConfirm] = useState<'enable' | 'shorter' | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const days = parseDays(text);
  const next = on ? days : null;
  const invalid = on && days === null;
  const dirty = next !== saved || invalid;

  const put = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.send<Retention>('PUT', '/api/settings/retention', { leaverPurgeDays: next });
      qc.setQueryData(KEY, r);
      toast.show(t('settings.saved'), 'success');
      setConfirm(null);
    } catch (e) {
      setErr(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    setTried(true);
    setErr(null);
    if (invalid) {
      document.getElementById(`${id}-days`)?.focus();
      return;
    }
    const kind = confirmKind(saved, next);
    if (kind) setConfirm(kind);
    else void put();
  };

  const status = retentionStatus(saved, next, invalid);
  const months = days !== null ? fmt.count(Math.round(days / 30.4)) : null;

  return (
    <section className="settings-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="settings-card__title">{t('settings.retention.title')}</h2>
      <p className="settings-card__explain">{t('settings.retention.explain')}</p>
      <p className="settings-card__note"><Icon name="info" size={16} />{t('settings.retention.noLeftAt')}</p>
      <form className="settings-form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Switch label={t('settings.retention.switch')} checked={on} onChange={(e) => { setOn(e.target.checked); setErr(null); }} />
        {on && (
          <div className="field settings-form__days">
            <label htmlFor={`${id}-days`} className="field__label">{t('settings.retention.days')}</label>
            <input
              id={`${id}-days`}
              className="input num"
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              value={text}
              aria-invalid={tried && invalid ? true : undefined}
              aria-describedby={`${id}-days-hint${tried && invalid ? ` ${id}-days-err` : ''}`}
              onChange={(e) => setText(e.target.value)}
            />
            <p id={`${id}-days-hint`} className="field-hint">
              {months !== null ? t('settings.retention.daysHint', { months }) : t('settings.retention.daysHintEmpty')}
            </p>
            {tried && invalid && <p id={`${id}-days-err`} className="field-error" role="alert">{t('settings.retention.err')}</p>}
          </div>
        )}
        <p className="settings-form__state" data-pending={status.pending ? '' : undefined} role="status">{status.text}</p>
        {err && !confirm && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{err}</p></div>}
        <div className="settings-form__actions">
          <button type="submit" className="button button--primary" disabled={!dirty || busy}>{busy && !confirm ? t('settings.saving') : t('settings.save')}</button>
        </div>
      </form>

      <Dialog
        open={confirm !== null}
        onClose={() => { if (!busy) setConfirm(null); }}
        size="sm"
        title={t('settings.confirmTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setConfirm(null)} disabled={busy}>{t('action.cancel')}</button>
            <button type="button" className="button button--primary" onClick={() => { void put(); }} disabled={busy}>
              {busy ? t('settings.saving') : confirm === 'enable' ? t('settings.confirmSave') : t('settings.save')}
            </button>
          </>
        )}
      >
        {confirm && next !== null && (
          <div className="confirm-body">
            <p>{t('settings.confirmBody', { days: fmt.count(next) })}</p>
            {confirm === 'shorter' && saved !== null && <p>{t('settings.confirmShorter', { from: fmt.count(saved), to: fmt.count(next) })}</p>}
            <p className="muted">{t('settings.retention.noLeftAt')}</p>
            {err && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{err}</p></div>}
          </div>
        )}
      </Dialog>
    </section>
  );
}
