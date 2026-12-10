// ARGE süresi penceresi (Hastaneler satır menüsü, yalnız yönetici): tek alan "ARGE süresi (%)", kişi düzenleme
// penceresiyle aynı doğrulama (rdInput.ts: 0–100, en çok bir ondalık; hata `rd.invalid`). Canlıda kayıt hemen yazılır
// (çağıran `PATCH /api/people/:id { rdBp }` gönderir; hata pencerede gösterilir), senaryo taslağında `setRd` işlemi
// olarak eklenir (çağıran iyimser ekler, pencere hemen kapanır). Değişmeyen değer gönderilmez ("Değişiklik yok").
// ARGE hastanesi işaretliyse maliyetin nereye yazıldığı söylenir. Girilen değer hiçbir iletiye ya da günlüğe yazılmaz.
import type { Person } from '@os/domain';
import { useId, useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { t, type TrKey } from '../i18n/tr.ts';
import { formatRdInput, rdChange } from '../rdInput.ts';
import { Field, inputProps } from '../scenario/ScenarioDialogs.tsx';

export function RdDialog({ person, mode, rdHospitalName, onClose, onSave }: {
  /** Düzenlenen kişi (canlıda canlı kayıt, senaryoda senaryo görünümü); null iken kapalı. */
  person: Person | null;
  mode: 'live' | 'scenario';
  /** ARGE hastanesinin adı (işaretli değilse null). */
  rdHospitalName: string | null;
  onClose: () => void;
  /** Kaydet: hata metni (canlı yazma başarısız) ya da null (başarılı; pencere kapanır). */
  onSave: (person: Person, rdBp: number) => Promise<string | null>;
}) {
  const uid = useId();
  const fieldId = `${uid}-rdPct`;
  const [text, setText] = useState('');
  const [error, setError] = useState<TrKey | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [nothing, setNothing] = useState(false);
  const [busy, setBusy] = useState(false);
  // Açılışta (ya da başka kişiye geçişte) alan kayıtlı değerle dolar; sıfırlama çizim sırasında (önceki kişinin değeri
  // bir kare bile görünmez). Açıkken kişi yenilense de yazılan korunur.
  const pid = person?.id ?? null;
  const [formFor, setFormFor] = useState<string | null>(null);
  if (pid !== formFor) {
    setFormFor(pid);
    if (person) {
      setText(formatRdInput(person.rdBp));
      setError(undefined);
      setProblem(null);
      setNothing(false);
    }
  }

  const save = async () => {
    if (!person || busy) return;
    const r = rdChange(text, person.rdBp);
    setError(r.error);
    setProblem(null);
    if (r.error) {
      document.getElementById(fieldId)?.focus();
      return;
    }
    if (r.rdBp === undefined) {
      setNothing(true);
      return;
    }
    setBusy(true);
    try {
      const p = await onSave(person, r.rdBp);
      if (p) setProblem(p);
      else onClose();
    } finally {
      setBusy(false);
    }
  };

  const full = person ? `${person.firstName} ${person.lastName}`.trim() : '';
  return (
    <Dialog
      open={person !== null}
      onClose={() => { if (!busy) onClose(); }}
      title={person ? t('rdDialog.title', { name: full }) : ''}
      size="sm"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>{t('action.cancel')}</button>
          <button type="submit" form={`${uid}-form`} className="button button--primary" disabled={busy} aria-busy={busy || undefined}>
            {busy ? t('live.saving') : t('entity.save')}
          </button>
        </>
      )}
    >
      {person && (
        <div className="live-edit rd-edit">
          <p className="live-note"><Icon name="info" size={16} /><span>{mode === 'live' ? t('live.note') : t('rdDialog.scenarioNote')}</span></p>
          <form id={`${uid}-form`} className="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <Field id={fieldId} label={t('rd.field')} error={error} hint={t('rd.hint')}>
              <input
                className="input num rd-edit__input"
                inputMode="decimal"
                autoComplete="off"
                value={text}
                onChange={(e) => { setText(e.target.value); setNothing(false); setError(undefined); }}
                {...inputProps(fieldId, error, true)}
              />
            </Field>
          </form>
          <p className="field-hint">{rdHospitalName ? t('rdDialog.target', { name: rdHospitalName }) : t('rdDialog.noTarget')}</p>
          {nothing && <p className="field-hint live-edit__nothing" role="status">{t('live.nothing')}</p>}
          {problem && (
            <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{problem}</p></div>
          )}
        </div>
      )}
    </Dialog>
  );
}
