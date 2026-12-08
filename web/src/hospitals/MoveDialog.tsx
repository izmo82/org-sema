// "Başka hastaneye taşı…": sürüklemesiz, tek işaretçili taşıma (telefonda birincil yol). Kişi ya da birim grubu için
// hedef hastane seçilir; şu anki hastane seçilemez. Elle girilmiş eforu olan kişiler varsa eforun korunacağı önceden
// söylenir (bırakınca satırda "Efor korundu" rozeti de çıkar).
import type { Hospital, Id, OrgState } from '@os/domain';
import { useEffect, useId, useMemo, useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { Tag } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { customEffort } from './board.ts';
import { dragPersonIds, sourceHospital, type HospitalDrag } from './hospitalDnd.ts';

export function MoveDialog({ src, view, headcount, onClose, onMove }: {
  /** Taşınacak öğe; null iken kapalı. */
  src: HospitalDrag | null;
  view: OrgState;
  headcount: ReadonlyMap<Id, number>;
  onClose: () => void;
  onMove: (src: HospitalDrag, target: Id) => void;
}) {
  const uid = useId();
  const [target, setTarget] = useState<Id | null>(null);
  useEffect(() => { setTarget(null); }, [src]);
  const info = useMemo(() => {
    if (!src) return null;
    const from = sourceHospital(view, src);
    const ids = dragPersonIds(view, src);
    const people = new Map(view.people.map((p) => [p.id, p]));
    const custom = ids.filter((id) => { const p = people.get(id); return p ? customEffort(p) : false; }).length;
    const fromName = view.hospitals.find((h) => h.id === from)?.name ?? t('change.unknown');
    let subject: string;
    if (src.kind === 'person') {
      const p = people.get(src.id);
      subject = t('hospitals.move.person', { name: p ? `${p.firstName} ${p.lastName}`.trim() : t('change.unknown'), hospital: fromName });
    } else {
      const u = view.units.find((x) => x.id === src.unitId);
      subject = t('hospitals.move.unit', { unit: u?.name ?? t('change.unknown'), n: fmt.count(ids.length), hospital: fromName });
    }
    return { from, subject, custom, count: ids.length };
  }, [src, view]);

  const submit = () => { if (src && target && target !== info?.from) onMove(src, target); };
  const choices: Hospital[] = view.hospitals;

  return (
    <Dialog
      open={src !== null}
      onClose={onClose}
      title={t('hospitals.move.title')}
      size="sm"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose}>{t('action.cancel')}</button>
          <button type="button" className="button button--primary" disabled={!target} onClick={submit}>
            <Icon name="moveTo" size={16} />{t('hospitals.move.submit')}
          </button>
        </>
      )}
    >
      {info && (
        <form className="move" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <p className="move__subject">{info.subject}</p>
          <fieldset className="move__choices">
            <legend className="field__label">{t('hospitals.move.pick')}</legend>
            {choices.map((h) => {
              const current = h.id === info.from;
              return (
                <label key={h.id} className={['move__choice', current && 'is-current', target === h.id && 'is-on'].filter(Boolean).join(' ')}>
                  <input
                    type="radio"
                    name={`${uid}-target`}
                    value={h.id}
                    checked={target === h.id}
                    disabled={current}
                    onChange={() => setTarget(h.id)}
                  />
                  <span className="move__name">{h.name}</span>
                  {h.isDistributor && <Tag>{t('hospitals.distributor')}</Tag>}
                  <span className="move__meta">
                    {current ? t('hospitals.move.current') : t('hospitals.people', { n: fmt.count(headcount.get(h.id) ?? 0) })}
                  </span>
                </label>
              );
            })}
          </fieldset>
          {info.custom > 0 && (
            <div className="notice notice--warning move__note">
              <Icon name="info" className="notice__icon" />
              <p>{info.count === 1 ? t('hospitals.move.effortNote') : t('hospitals.move.effortNoteMany', { n: fmt.count(info.custom) })}</p>
            </div>
          )}
        </form>
      )}
    </Dialog>
  );
}
