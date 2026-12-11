// /yonetim/yedekleme (yalnız yönetici; App.tsx korur): tam yedek indirme, yedekten geri yükleme (önce denetim + karşılaştırma,
// sonra onay), geri yükleme öncesi otomatik yedeği indirme. API: /api/backup/{summary,download,preview,restore,pre-restore}.
// Dosya içeriği yalnız bellekte; günlüğe ya da tarayıcı deposuna yazılmaz.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { backupRows, type BackupCounts } from '../../admin/backupModel.ts';
import { api, describeError } from '../../api.ts';
import { Skeleton } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { useToast } from '../../components/Toast.tsx';
import { saveBlob } from '../../download.ts';
import { fmt } from '../../format.ts';
import { t } from '../../i18n/tr.ts';

interface Summary { counts: BackupCounts; preRestore: { createdAt: string } | null }
interface Preview { createdAt: string; counts: BackupCounts; missingPhotos: number; keyConverted: boolean }
const KEY = ['backup', 'summary'] as const;

export function BackupPage() {
  const q = useQuery({ queryKey: KEY, queryFn: () => api.get<Summary>('/api/backup/summary') });
  return (
    <div className="page page--admin page--backup">
      <header className="page-head admin-head">
        <h1 className="page-title">{t('page.yedekleme')}</h1>
      </header>
      <p className="page-lead admin-lead">{t('backup.lead')}</p>
      {q.error ? (
        <div className="admin-state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(q.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={() => { void q.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : q.isPending ? (
        <Skeleton rows={4} />
      ) : (
        <div className="backup-cards">
          <TakeCard counts={q.data.counts} />
          <RestoreCard counts={q.data.counts} />
          <PreRestoreCard pre={q.data.preRestore} />
        </div>
      )}
    </div>
  );
}

function TakeCard({ counts }: { counts: BackupCounts }) {
  const id = useId();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const take = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { blob, filename } = await api.download('/api/backup/download');
      saveBlob(blob, filename ?? 'org-sema-yedek.osyedek');
      toast.show(t('backup.take.done'), 'success');
    } catch (e) {
      setErr(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="settings-card__title">{t('backup.take.title')}</h2>
      <p className="settings-card__explain">{t('backup.take.explain')}</p>
      <p className="settings-card__note"><Icon name="info" size={16} />{t('backup.take.secure')}</p>
      <CountTable now={counts} caption={t('backup.now')} />
      {err && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{err}</p></div>}
      <div className="settings-form__actions">
        <button type="button" className="button button--primary" onClick={() => { void take(); }} disabled={busy}>
          <Icon name="download" size={16} />{busy ? t('backup.take.busy') : t('backup.take.button')}
        </button>
      </div>
    </section>
  );
}

function RestoreCard({ counts }: { counts: BackupCounts }) {
  const id = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ createdAt: string; people: number; photos: number } | null>(null);

  const form = (f: File) => {
    const fd = new FormData();
    fd.append('file', f, f.name);
    return fd;
  };

  const pick = async (f: File) => {
    setFile(f);
    setPreview(null);
    setErr(null);
    setDone(null);
    setChecking(true);
    try {
      setPreview(await api.send<Preview>('POST', '/api/backup/preview', form(f)));
    } catch (e) {
      setErr(describeError(e));
    } finally {
      setChecking(false);
    }
  };

  const restore = async () => {
    if (!file || !preview) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.send<{ createdAt: string; counts: BackupCounts }>('POST', '/api/backup/restore', form(file));
      setConfirm(false);
      setFile(null);
      setPreview(null);
      setDone({ createdAt: r.createdAt, people: r.counts.tables.people ?? 0, photos: r.counts.photos });
      toast.show(t('backup.restore.done', { date: fmt.dateTime(r.createdAt) }), 'success');
      // Her ekran yeni veriyi çeksin (özet dahil).
      await qc.invalidateQueries();
    } catch (e) {
      setErr(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="settings-card__title">{t('backup.restore.title')}</h2>
      <p className="settings-card__explain">{t('backup.restore.explain')}</p>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        accept=".osyedek"
        data-testid="backup-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void pick(f);
        }}
      />
      {done && (
        <div className="notice notice--neutral" role="status">
          <Icon name="check" className="notice__icon" />
          <p>{t('backup.restore.done', { date: fmt.dateTime(done.createdAt) })} {t('backup.restore.doneBody', { people: fmt.count(done.people), photos: fmt.count(done.photos) })}</p>
        </div>
      )}
      {checking && file && <p className="settings-form__state" role="status">{t('backup.restore.checking', { file: file.name })}</p>}
      {preview && file && (
        <div className="backup-preview">
          <p className="backup-preview__meta">{t('backup.restore.file', { file: file.name })}</p>
          <p className="backup-preview__meta">{t('backup.restore.createdAt', { date: fmt.dateTime(preview.createdAt) })}</p>
          {preview.keyConverted && <p className="settings-card__note"><Icon name="info" size={16} />{t('backup.restore.keyConverted')}</p>}
          {preview.missingPhotos > 0 && <p className="settings-card__note"><Icon name="info" size={16} />{t('backup.restore.missingPhotos', { n: fmt.count(preview.missingPhotos) })}</p>}
          <CountTable now={counts} backup={preview.counts} caption={t('backup.restore.title')} />
        </div>
      )}
      {err && !confirm && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{err}</p></div>}
      <div className="settings-form__actions">
        <button type="button" className={preview ? 'button button--secondary' : 'button button--primary'} onClick={() => input.current?.click()} disabled={checking || busy}>
          <Icon name="upload" size={16} />{file ? t('backup.restore.pickOther') : t('backup.restore.pick')}
        </button>
        {preview && (
          <button type="button" className="button button--primary" onClick={() => { setErr(null); setConfirm(true); }} disabled={busy}>
            {t('backup.restore.button')}
          </button>
        )}
      </div>

      <Dialog
        open={confirm}
        onClose={() => { if (!busy) setConfirm(false); }}
        size="sm"
        title={t('backup.restore.confirmTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setConfirm(false)} disabled={busy}>{t('action.cancel')}</button>
            <button type="button" className="button button--primary" onClick={() => { void restore(); }} disabled={busy}>
              {busy ? t('backup.restore.busy') : t('backup.restore.button')}
            </button>
          </>
        )}
      >
        {confirm && preview && (
          <div className="confirm-body">
            <p>{t('backup.restore.confirmBody')}</p>
            <p>{t('backup.restore.createdAt', { date: fmt.dateTime(preview.createdAt) })}</p>
            <p>{t('backup.restore.confirmSafety')}</p>
            <p className="muted">{t('backup.restore.confirmKeep')}</p>
            {err && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{err}</p></div>}
          </div>
        )}
      </Dialog>
    </section>
  );
}

function PreRestoreCard({ pre }: { pre: Summary['preRestore'] }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const get = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { blob, filename } = await api.download('/api/backup/pre-restore');
      saveBlob(blob, filename ?? 'org-sema-geri-yukleme-oncesi.osyedek');
    } catch (e) {
      setErr(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="settings-card__title">{t('backup.pre.title')}</h2>
      <p className="settings-card__explain">{t('backup.pre.explain')}</p>
      <p className="settings-form__state" role="status">{pre ? t('backup.pre.at', { date: fmt.dateTime(pre.createdAt) }) : t('backup.pre.none')}</p>
      {err && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{err}</p></div>}
      {pre && (
        <div className="settings-form__actions">
          <button type="button" className="button button--secondary" onClick={() => { void get(); }} disabled={busy}>
            <Icon name="download" size={16} />{t('backup.pre.button')}
          </button>
        </div>
      )}
    </section>
  );
}

function CountTable({ now, backup, caption }: { now: BackupCounts; backup?: BackupCounts; caption: string }) {
  const rows = backupRows(now, backup);
  return (
    <table className="backup-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{t('backup.col.item')}</th>
          <th scope="col" className="num">{t('backup.col.now')}</th>
          {backup && <th scope="col" className="num">{t('backup.col.backup')}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} data-changed={backup && r.now !== r.backup ? '' : undefined}>
            <th scope="row">{t(r.label)}</th>
            <td className="num">{fmt.count(r.now)}</td>
            {backup && <td className="num">{fmt.count(r.backup ?? 0)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
