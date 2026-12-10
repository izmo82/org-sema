// Önizleme özeti ve yeniden yükleme grupları (Yeni / Değişen / Kaldırılan / Belirsiz). Tutarlar tam `fmt.money` ile.
// Atlanan satırlar ve uyarılar ham kod olarak değil, Türkçe metinle, sayı ve satır yerleriyle gösterilir.
import type { BudgetItem, Id } from '@os/domain';
import { useId, useState } from 'react';
import { Select, TableWrap } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { answerBodies, autoHospitalText, droppedDecision, groupIssues, mappedHospitalText, type BudgetPreview, type IssueGroup } from './importModel.ts';

/** Ayrıntı listelerinde en çok bu kadar satır yeri (sayı başlıkta tam). */
const ROWS_MAX = 20;
/** Gruplarda en çok bu kadar kalem satırı. */
const LIST_MAX = 100;

type AnswerBody = ReturnType<(typeof answerBodies)[keyof typeof answerBodies]>;

/** "Değiştir": eşlenmiş sayfa öneklerinin hastanesini, soru kartındaki seçiciyle aynı biçimde, cevapla geçersiz kılar. */
function MapChange({ entries, hospitals, busy, onAnswer }: {
  entries: NonNullable<BudgetPreview['autoHospitals']>;
  hospitals: readonly { id: Id; name: string }[];
  busy: boolean;
  onAnswer: (b: AnswerBody) => void;
}) {
  const [open, setOpen] = useState(false);
  const uid = useId();
  return (
    <div className="budget-map-change">
      <button type="button" className="button button--ghost button--sm" aria-expanded={open} aria-controls={`${uid}-map`} onClick={() => setOpen((v) => !v)}>
        {t('budget.import.mapChange')}
      </button>
      {open && (
        <div id={`${uid}-map`} className="budget-map-change__list">
          {entries.map((e, i) => (
            <div key={e.prefix} className="field">
              <label htmlFor={`${uid}-${i}`}>{t('budget.import.mapChangeFor', { prefix: e.prefix })}</label>
              <Select id={`${uid}-${i}`} value={e.hospitalId} disabled={busy} onChange={(ev) => { if (ev.target.value && ev.target.value !== e.hospitalId) onAnswer(answerBodies.hospital(e.prefix, ev.target.value)); }}>
                {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </Select>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PreviewSummary({ preview, hospitals, busy = false, onAnswer }: {
  preview: BudgetPreview;
  hospitals: readonly { id: Id; name: string }[];
  busy?: boolean;
  onAnswer: (b: AnswerBody) => void;
}) {
  const nameOf = (id: Id) => hospitals.find((h) => h.id === id)?.name ?? t('budget.panel.unknownHospital');
  const auto = autoHospitalText(preview, nameOf);
  const mapped = mappedHospitalText(preview, nameOf);
  const skipped = groupIssues(preview.skipped, 'skipped');
  const warnings = groupIssues(preview.warnings, 'warning');
  return (
    <section className="budget-panel-section" aria-labelledby="budget-sum-title">
      <h3 id="budget-sum-title" className="budget-panel-section__title">{t('budget.import.summary')}</h3>
      <dl className="budget-facts">
        <div className="budget-fact"><dt>{t('budget.import.file')}</dt><dd>{preview.filename}</dd></div>
        <div className="budget-fact"><dt>{t('budget.import.kindLabel')}</dt><dd>{t(`budget.tab.${preview.kind}`)}</dd></div>
        <div className="budget-fact"><dt>{t('budget.import.sheets')}</dt><dd className="num">{fmt.count(preview.counts.sheets)}</dd></div>
        <div className="budget-fact"><dt>{t('budget.import.itemsRead')}</dt><dd className="num">{fmt.count(preview.counts.items)}</dd></div>
        <div className="budget-fact"><dt>{t('budget.import.total')}</dt><dd className="num">{fmt.money(preview.total)}</dd></div>
      </dl>
      {auto !== null && <p className="field-hint">{t('budget.import.autoHospitals', { list: auto })}</p>}
      {auto !== null && <MapChange entries={preview.autoHospitals ?? []} hospitals={hospitals} busy={busy} onAnswer={onAnswer} />}
      {mapped !== null && <p className="field-hint">{t('budget.import.mappedHospitals', { list: mapped })}</p>}
      {mapped !== null && <MapChange entries={preview.mappedHospitals ?? []} hospitals={hospitals} busy={busy} onAnswer={onAnswer} />}
      {preview.counts.skippedTemplate > 0 && <p className="field-hint">{t('budget.import.template', { n: fmt.count(preview.counts.skippedTemplate) })}</p>}

      {preview.excelEmpty.length > 0 && (
        <details className="budget-issue">
          <summary>{t('budget.import.excelEmpty', { n: fmt.count(preview.excelEmpty.length) })}</summary>
          <ul className="budget-issue__list">
            {preview.excelEmpty.slice(0, LIST_MAX).map((x) => <li key={x.itemRef}>{x.name}</li>)}
          </ul>
          {preview.excelEmpty.length > LIST_MAX && <p className="field-hint">{t('budget.import.rowsMore', { n: fmt.count(preview.excelEmpty.length - LIST_MAX) })}</p>}
        </details>
      )}

      {skipped.length > 0 && <IssueBlock title={t('budget.import.skippedTitle')} groups={skipped} tone="danger" />}
      {warnings.length > 0 && <IssueBlock title={t('budget.import.warningsTitle')} groups={warnings} tone="warning" />}
    </section>
  );
}

function IssueBlock({ title, groups, tone }: { title: string; groups: IssueGroup[]; tone: 'danger' | 'warning' }) {
  return (
    <div className={`notice notice--${tone} budget-issues`} role="note">
      <Icon name="alert" className="notice__icon" />
      <div>
        <p className="notice__title">{title}</p>
        <ul className="budget-issues__list">
          {groups.map((g) => (
            <li key={g.code}>
              <p>{t(g.key)}</p>
              <details>
                <summary>{t('budget.import.showRows', { n: fmt.count(g.count) })}</summary>
                <ul className="budget-issue__list">
                  {g.rows.slice(0, ROWS_MAX).map((r) => <li key={`${r.sheet}!${r.row}`}>{t('budget.import.rowAt', { sheet: r.sheet, row: r.row })}</li>)}
                </ul>
                {g.rows.length > ROWS_MAX && <p className="field-hint">{t('budget.import.rowsMore', { n: fmt.count(g.rows.length - ROWS_MAX) })}</p>}
              </details>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function PreviewGroups({ preview, items, hospitals, pairs, busy, onAnswer }: {
  preview: BudgetPreview;
  /** Yüklü bütçe kalemleri: düşen kararı önceki kaynaktan okumak için. */
  items: readonly Pick<BudgetItem, 'id' | 'amountSource'>[];
  hospitals: readonly { id: Id; name: string }[];
  /** Bu oturumda elle eşlenen yeni satırlar: ref → kaldırılan kalem kimliği. */
  pairs: Readonly<Record<string, Id>>;
  busy: boolean;
  onAnswer: (b: AnswerBody) => void;
}) {
  const g = preview.groups;
  const hospitalName = (id: Id) => hospitals.find((h) => h.id === id)?.name ?? t('budget.panel.unknownHospital');
  return (
    <section className="budget-panel-section" aria-labelledby="budget-groups-title">
      <h3 id="budget-groups-title" className="budget-panel-section__title">{t('budget.import.groups')}</h3>
      {preview.counts.unchanged > 0 && <p className="field-hint">{t('budget.import.unchangedCount', { n: fmt.count(preview.counts.unchanged) })}</p>}

      <Group title={t('budget.import.group.added')} n={g.added.length}>
        <Rows
          label={t('budget.import.group.added')}
          head={[t('budget.import.col.name'), t('budget.import.col.sheet'), t('budget.import.col.annual')]}
          rows={g.added.slice(0, LIST_MAX).map((a) => ({ key: a.ref, cells: [a.name, a.sheet, <span className="num">{fmt.money(a.annual)}</span>] }))}
        />
      </Group>

      <Group title={t('budget.import.group.changed')} n={g.changed.length}>
        <Rows
          label={t('budget.import.group.changed')}
          head={[t('budget.import.col.name'), t('budget.import.col.sheet'), t('budget.import.col.prev'), t('budget.import.col.annual'), t('budget.import.col.note')]}
          rows={g.changed.slice(0, LIST_MAX).map((c) => {
            const dropped = droppedDecision(c, items);
            const pairedWith = pairs[c.ref];
            return {
              key: c.ref,
              warn: dropped !== null,
              cells: [
                c.name,
                c.sheet,
                <span className="num">{fmt.money(c.previousAnnual)}</span>,
                <span className="num">{fmt.money(c.annual)}</span>,
                <>
                  {c.signatureChanged ? t('budget.import.sigChanged') : t('budget.import.amountChanged')}
                  {dropped && (
                    <span className="budget-dropped" role="note">
                      <Icon name="alert" size={14} className="notice__icon" />
                      <strong>{t('budget.import.droppedBadge')}</strong> {t('budget.import.dropped', { decision: t(`budget.source.${dropped}`) })}
                    </span>
                  )}
                  {pairedWith && (
                    <span className="budget-dropped">
                      <span className="budget-badge">{t('budget.import.paired')}</span>{' '}
                      <button type="button" className="button button--ghost button--sm" disabled={busy}
                        aria-label={t('budget.import.pairUndoFor', { name: c.name })}
                        onClick={() => onAnswer(answerBodies.pair(c.ref, null))}>
                        {t('budget.import.pairUndo')}
                      </button>
                    </span>
                  )}
                </>,
              ],
            };
          })}
        />
      </Group>

      {/* Kaldırılanlar: düzenlemesi olanlar sunucudan önce gelir ve uyarılıdır; yeniyle eşleme buradan yapılır */}
      <Group title={t('budget.import.group.removed')} n={g.removed.length}>
        {g.removed.some((r) => r.hasEdits) && (
          <p className="notice notice--warning" role="note"><Icon name="alert" className="notice__icon" /><span>{t('budget.import.removedWarn')}</span></p>
        )}
        {g.removed.length > 0 && <p className="field-hint">{t('budget.import.removedNote')}</p>}
        <Rows
          label={t('budget.import.group.removed')}
          head={[t('budget.import.col.name'), t('budget.import.col.hospital'), t('budget.import.col.annual'), t('budget.import.col.pair')]}
          rows={g.removed.slice(0, LIST_MAX).map((r) => ({
            key: r.id,
            warn: r.hasEdits,
            cells: [
              <>{r.name}{r.hasEdits && <span className="budget-badge budget-badge--excluded">{t('budget.import.removedEdits')}</span>}</>,
              <>{hospitalName(r.hospitalId)}{r.subLabel && <span className="budget-sub">{r.subLabel}</span>}</>,
              <span className="num">{fmt.money(r.annual)}</span>,
              <PairSelect name={r.name} options={g.added} busy={busy} onPick={(ref) => onAnswer(answerBodies.pair(ref, r.id))} />,
            ],
          }))}
        />
      </Group>

      <Group title={t('budget.import.group.ambiguous')} n={g.ambiguous.length}>
        <Rows
          label={t('budget.import.group.ambiguous')}
          head={[t('budget.import.col.name'), t('budget.import.col.sheet'), t('budget.import.col.annual')]}
          rows={g.ambiguous.slice(0, LIST_MAX).map((a) => ({ key: a.ref, cells: [a.name, a.sheet, <span className="num">{fmt.money(a.annual)}</span>] }))}
        />
      </Group>
    </section>
  );
}

function Group({ title, n, children }: { title: string; n: number; children: React.ReactNode }) {
  return (
    <div className="budget-group">
      <h4 className="budget-group__title">{title} <span className="budget-muted">({fmt.count(n)})</span></h4>
      {n === 0 ? <p className="field-hint">{t('budget.import.groupEmpty')}</p> : children}
      {n > LIST_MAX && <p className="field-hint">{t('budget.import.rowsMore', { n: fmt.count(n - LIST_MAX) })}</p>}
    </div>
  );
}

function Rows({ label, head, rows }: { label: string; head: string[]; rows: { key: string; warn?: boolean; cells: React.ReactNode[] }[] }) {
  return (
    <TableWrap label={label}>
      <table className="table budget-table budget-import-table" aria-label={label}>
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.warn ? 'budget-import-row--warn' : undefined}>
              {r.cells.map((c, i) => <td key={i} className={i === 0 ? 'budget-table__name' : undefined}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** "Kaldırılanı yeniyle eşle": yeni (eklenecek) satırların açılır listesi; seçim hemen manuel eşleme olarak gönderilir. */
function PairSelect({ name, options, busy, onPick }: {
  name: string;
  options: BudgetPreview['groups']['added'];
  busy: boolean;
  onPick: (ref: string) => void;
}) {
  const uid = useId();
  if (options.length === 0) return <span className="budget-muted">–</span>;
  return (
    <>
      <label htmlFor={uid} className="sr-only">{t('budget.import.pairFor', { name })}</label>
      <Select id={uid} value="" disabled={busy} onChange={(e) => { if (e.target.value) onPick(e.target.value); }}>
        <option value="">{t('budget.import.pairPlaceholder')}</option>
        {options.map((a) => <option key={a.ref} value={a.ref}>{t('budget.import.pairOption', { name: a.name, sheet: a.sheet })}</option>)}
      </Select>
    </>
  );
}
