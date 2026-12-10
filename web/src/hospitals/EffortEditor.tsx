// Efor ve ARGE düzenleyici (yönetici; senaryo taslağında ve canlıda): her hastane için kaydırıcı ve Türkçe yüzde alanı
// ("33,33", "50"), en altta ARGE satırı (kaydırıcı + alan, en çok bir ondalık), toplam göstergesi, "Eşit böl".
// Kural A (kullanıcı 2026-12-10): hastaneler + ARGE tam %100 (10000 baz puan) değilse Kaydet kapalı ve nedeni görünür
// yazılı; toplam asla sessizce düzeltilmez. "Eşit böl" yalnız hastane satırlarını (100 − ARGE) üzerinden böler.
// Senaryoda Kaydet tek `setEffort { effort, rdBp? }` işlemi gönderir (ARGE değişmediyse rdBp gövdeye girmez); canlıda
// çağıran tek `PATCH /api/people/:id { effort, rdBp? }` gönderir, hata pencerede gösterilir. Saf mantık: effortInput.ts.
// Kaydırıcı adımı %1 (ok tuşları), PageUp/PageDown %10; ince ayar alandan (en çok iki ondalık).
// Taslak kişiye bağlıdır: açıkken kişi nesnesi yenilense de (ör. bekleyen bir işlem sonuçlandı) yazılan kalır; başka
// kişiye geçince ya da kapanınca atılır. İlk karede kişinin kayıtlı eforu görünür (önceki kişinin satırları değil).
import type { EffortShare, Hospital, Id, Person } from '@os/domain';
import { useId, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { Tag } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { checkEffort, draftRows, editDraft, evenSplit, formatEffortInput, rdRow, setRdRow, setRow, type EffortDraft, type EffortRow, type RdRow } from './effortInput.ts';
import { formatRdInput } from '../rdInput.ts';

const STEP = 100;
const PAGE = 1000;

export function EffortEditor({ person, hospitals, mode = 'scenario', initialRdBp, onClose, onSave }: {
  /** Düzenlenen kişi (senaryo görünümünden ya da canlıdan); null iken kapalı. */
  person: Person | null;
  hospitals: readonly Hospital[];
  /** Canlıda kayıt hemen yazılır (not ve hata pencerede); senaryoda değişiklik listesine eklenir. */
  mode?: 'live' | 'scenario';
  /** ARGE satırının açılış değeri (kişi düzenleme penceresinde girilen); verilmezse kişinin kayıtlı ARGE'si. */
  initialRdBp?: number;
  onClose: () => void;
  /** Kaydet. Canlıda hata metni (yazma başarısız) ya da null (başarılı; çağıran kapatır) döndüren söz. */
  onSave: (personId: Id, effort: EffortShare[], rdBp: number) => void | Promise<string | null>;
}) {
  const [draft, setDraft] = useState<EffortDraft | null>(null);
  const [rdDraft, setRdDraft] = useState<RdRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // kişi değişince (kapanınca da) taslak atılır: çizim sırasında, eski taslak bir kare bile görünmez
  const pid = person?.id ?? null;
  const [draftFor, setDraftFor] = useState<Id | null>(pid);
  if (draftFor !== pid) {
    setDraftFor(pid);
    setDraft(null);
    setRdDraft(null);
    setProblem(null);
  }
  const rd = rdDraft ?? rdRow(initialRdBp ?? person?.rdBp ?? 0);
  const setRd = (change: { text: string } | { bp: number }) => { setRdDraft(setRdRow(rd, change)); setProblem(null); };
  const rows = draftRows(draft && draft.personId === pid ? draft : null, person, hospitals);
  const setRows = (edit: (rs: EffortRow[]) => EffortRow[]) => {
    if (person) setDraft((d) => editDraft(d, person, hospitals, edit));
    setProblem(null);
  };
  const uid = useId();
  const statusId = `${uid}-status`;
  const reasonId = `${uid}-reason`;
  const splitNoteId = `${uid}-split`;
  const ids = useMemo(() => new Set(hospitals.map((h) => h.id)), [hospitals]);
  const check = person ? checkEffort(rows, person.effort, ids, { row: rd, current: person.rdBp }) : null;
  const split = evenSplit(rows, rd.valid ? rd.bp : 0);
  const rdHospital = hospitals.find((h) => h.isRd === true) ?? null;
  const rdFieldId = `${uid}-rd`;
  const rdErrId = `${rdFieldId}-err`;
  const full = person ? `${person.firstName} ${person.lastName}`.trim() : '';

  const bump = (r: EffortRow, e: KeyboardEvent<HTMLInputElement>) => {
    const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? STEP
      : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -STEP
        : e.key === 'PageUp' ? PAGE : e.key === 'PageDown' ? -PAGE : null;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? 10000 : d === null ? null : Math.min(10000, Math.max(0, r.bp + d));
    if (to === null) return;
    e.preventDefault();
    setRows((rs) => setRow(rs, r.hospitalId, { bp: to }));
  };

  const reason = !check ? null
    : check.block === 'invalid' ? t('effort.blockedInvalid')
      : check.block === 'sum' ? t('effort.blockedSum', { total: fmt.pct(check.total) })
        : check.block === 'rule' ? t('effort.blockedRule')
          : check.block === 'same' ? t('effort.blockedSame') : null;
  const statusText = !check ? '' : check.status === 'ok' ? t('effort.ok')
    : check.status === 'under' ? t('effort.under', { pct: fmt.pct(10000 - check.total) }) : t('effort.over', { pct: fmt.pct(check.total - 10000) });

  const save = async () => {
    if (!person || !check || check.block || busy) return;
    const r = onSave(person.id, check.effort, rd.bp);
    if (!r) return;
    setBusy(true);
    try {
      const p = await r;
      if (p) setProblem(p);
    } finally {
      setBusy(false);
    }
  };
  const bumpRd = (e: KeyboardEvent<HTMLInputElement>) => {
    const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? STEP
      : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -STEP
        : e.key === 'PageUp' ? PAGE : e.key === 'PageDown' ? -PAGE : null;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? 10000 : d === null ? null : Math.min(10000, Math.max(0, rd.bp + d));
    if (to === null) return;
    e.preventDefault();
    setRd({ bp: to });
  };

  return (
    <Dialog
      open={person !== null}
      onClose={() => { if (!busy) onClose(); }}
      title={t('effort.title', { name: full })}
      size="md"
      actions={(
        <>
          {/* neden Kaydet'in açıklaması (aria-describedby); canlı bölge yalnız toplam durumu: her tuşta bir kez okunur */}
          {reason && <p id={reasonId} className="effort__reason">{reason}</p>}
          <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>{t('action.cancel')}</button>
          <button
            type="button"
            className="button button--primary"
            aria-disabled={check?.block ? true : undefined}
            aria-describedby={reason ? reasonId : undefined}
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={() => { void save(); }}
          >
            {busy ? t('live.saving') : t('action.save')}
          </button>
        </>
      )}
    >
      {person && check && (
        <form className="effort" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {mode === 'live'
            ? <p className="live-note"><Icon name="info" size={16} /><span>{t('live.note')}</span></p>
            : person.rdBp > 0 || rd.bp > 0 ? <p className="live-note"><Icon name="info" size={16} /><span>{t('effort.scenarioNote')}</span></p> : null}
          <p className="field-hint">{t('effort.intro')}</p>
          <ul className="effort__rows">
            {hospitals.map((h) => {
              const r = rows.find((x) => x.hospitalId === h.id);
              if (!r) return null;
              const fieldId = `${uid}-${h.id}`;
              const errId = `${fieldId}-err`;
              return (
                <li key={h.id} className="effort__row">
                  <div className="effort__label">
                    <label htmlFor={fieldId} className="field__label">{h.name}</label>
                    {h.id === person.payrollHospitalId && <Tag>{t('effort.payroll')}</Tag>}
                    {h.isDistributor && <Tag>{t('hospitals.distributor')}</Tag>}
                  </div>
                  <input
                    type="range"
                    className="effort__slider"
                    min={0}
                    max={10000}
                    step={1}
                    value={r.bp}
                    aria-label={t('effort.slider', { hospital: h.name })}
                    aria-valuetext={fmt.pct(r.bp)}
                    style={{ '--fill': `${r.bp / 100}%` } as CSSProperties}
                    onKeyDown={(e) => bump(r, e)}
                    onChange={(e) => {
                      // sürüklerken %0,5'e yuvarlanır (ince ayar alandan)
                      const v = Math.round(Number(e.target.value) / 50) * 50;
                      setRows((rs) => setRow(rs, h.id, { bp: v }));
                    }}
                  />
                  <span className="effort__field">
                    <span className="effort__unit" aria-hidden="true">%</span>
                    <input
                      id={fieldId}
                      className="input num"
                      inputMode="decimal"
                      autoComplete="off"
                      value={r.text}
                      aria-label={t('effort.field', { hospital: h.name })}
                      aria-invalid={!r.valid || undefined}
                      aria-describedby={!r.valid ? errId : undefined}
                      onChange={(e) => setRows((rs) => setRow(rs, h.id, { text: e.target.value }))}
                      onBlur={() => { if (r.valid && r.text !== formatEffortInput(r.bp)) setRows((rs) => setRow(rs, h.id, { bp: r.bp })); }}
                    />
                  </span>
                  {!r.valid && <p id={errId} className="field-error effort__error">{t('effort.invalid')}</p>}
                </li>
              );
            })}
            <li className="effort__row effort__row--rd">
              <div className="effort__label">
                <label htmlFor={rdFieldId} className="field__label">{t('effort.rdLabel')}</label>
                {rdHospital && <Tag>{rdHospital.name}</Tag>}
              </div>
              <input
                type="range"
                className="effort__slider"
                min={0}
                max={10000}
                step={1}
                value={rd.bp}
                aria-label={t('effort.rdSlider')}
                aria-valuetext={fmt.pct(rd.bp)}
                style={{ '--fill': `${rd.bp / 100}%` } as CSSProperties}
                onKeyDown={bumpRd}
                onChange={(e) => setRd({ bp: Math.round(Number(e.target.value) / 50) * 50 })}
              />
              <span className="effort__field">
                <span className="effort__unit" aria-hidden="true">%</span>
                <input
                  id={rdFieldId}
                  className="input num"
                  inputMode="decimal"
                  autoComplete="off"
                  value={rd.text}
                  aria-label={t('effort.rdField')}
                  aria-invalid={!rd.valid || undefined}
                  aria-describedby={!rd.valid ? rdErrId : `${rdFieldId}-hint`}
                  onChange={(e) => setRd({ text: e.target.value })}
                  onBlur={() => { if (rd.valid && rd.text !== formatRdInput(rd.bp)) setRd({ bp: rd.bp }); }}
                />
              </span>
              {!rd.valid && <p id={rdErrId} className="field-error effort__error">{t('rd.invalid')}</p>}
              <p id={`${rdFieldId}-hint`} className="field-hint effort__rd-hint">
                {rdHospital ? t('effort.rdTarget', { name: rdHospital.name }) : t('effort.rdNoTarget')}
              </p>
            </li>
          </ul>
          <div className={`effort__total effort__total--${check.status}`}>
            <div className="effort__total-line">
              <span className="effort__total-label">{t('effort.total')}</span>
              <span className="effort__total-value num">{fmt.pct(check.total)}</span>
              <span id={statusId} className="effort__status" role="status">
                <Icon name={check.status === 'ok' ? 'check' : 'alert'} size={14} />
                {statusText}
              </span>
            </div>
            <div className="effort__meter" aria-hidden="true">
              <span className="effort__meter-fill" style={{ '--fill': `${Math.min(100, check.total / 100)}%` } as CSSProperties} />
            </div>
          </div>
          <div className="effort__split">
            <button
              type="button"
              className="button button--secondary button--sm"
              aria-disabled={split ? undefined : true}
              aria-describedby={splitNoteId}
              onClick={() => { if (split) setRows(() => split); }}
            >
              {t('effort.split')}
            </button>
            <p id={splitNoteId} className="field-hint">
              {rd.bp > 0
                ? (split ? t('effort.splitHintRd', { pct: fmt.pct(10000 - rd.bp) }) : t('effort.splitBlockedRd'))
                : (split ? t('effort.splitHint') : t('effort.splitBlocked'))}
            </p>
          </div>
          {problem && (
            <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{problem}</p></div>
          )}
        </form>
      )}
    </Dialog>
  );
}
