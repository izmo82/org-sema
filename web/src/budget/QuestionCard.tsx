// Önizleme soruları: tek seferde tek kart (sıra importModel.questionList), ilerleme "3 / 12", ileri/geri. Cevap seçilir
// seçilmez sunucuya gider (sunucu tek doğruluk kaynağı); önizleme yanıtla yenilenir. Tutarlar tam `fmt.money` ile.
import type { Currency, Id } from '@os/domain';
import { useId, useState } from 'react';
import { Select } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t, type TrKey } from '../i18n/tr.ts';
import {
  answerBodies, hospitalChoice, manualCurrencies, manualFromForm, questionList, type AmbiguousQuestion, type BudgetPreview,
  type DiscrepancyAnswer, type DiscrepancyQuestion, type HospitalQuestion, type QuestionRef,
} from './importModel.ts';

type AnswerBody = ReturnType<(typeof answerBodies)[keyof typeof answerBodies]>;
type Hospital = { id: Id; name: string };

/** Cevaptan sonra odak buraya taşınır: sıradaki kartın başlığı ya da (soru kalmadıysa) durum satırı. */
export const Q_HEADING_ID = 'budget-q-heading';
export const Q_STATUS_ID = 'budget-q-status';

const keyOf = (q: QuestionRef) => `${q.kind}:${q.ref}`;

export function QuestionFlow({ preview, current, onGo, hospitals, busy, onAnswer }: {
  preview: BudgetPreview;
  /** Kullanıcının seçtiği soru; yok ya da listede değilse sıradaki cevapsız soru. */
  current: QuestionRef | null;
  onGo: (q: QuestionRef | null) => void;
  hospitals: readonly Hospital[];
  busy: boolean;
  onAnswer: (body: AnswerBody) => void;
}) {
  const list = questionList(preview);
  if (list.length === 0) return null;
  const idx = current ? list.findIndex((q) => keyOf(q) === keyOf(current)) : -1;
  const at = idx >= 0 ? idx : -1;
  const q = at >= 0 ? list[at]! : null;
  const open = list.filter((x) => isUnanswered(preview, x)).length;

  return (
    <section className="budget-q" aria-labelledby="budget-q-title">
      <div className="budget-q__head">
        <h3 id="budget-q-title" className="budget-panel-section__title">{t('budget.import.q.title')}</h3>
        {q && <p className="budget-q__progress" aria-live="polite">{t('budget.import.q.progress', { n: fmt.count(at + 1), total: fmt.count(list.length) })}</p>}
      </div>
      <p className="field-hint" role="status" id={Q_STATUS_ID} tabIndex={-1}>{open > 0 ? t('budget.import.q.open', { n: fmt.count(open) }) : t('budget.import.q.allDone')}</p>

      {q ? (
        <div className="budget-q__card" role="group" aria-label={t('budget.import.q.card')} key={keyOf(q)}>
          {q.kind === 'hospital' && <HospitalCard q={preview.questions.hospital.find((x) => x.prefix === q.ref)!} hospitals={hospitals} busy={busy} onAnswer={onAnswer} />}
          {q.kind === 'discrepancy' && <DiscrepancyCard q={preview.questions.discrepancy.find((x) => x.ref === q.ref)!} currencies={manualCurrencies(preview)} busy={busy} onAnswer={onAnswer} />}
          {q.kind === 'ambiguous' && <AmbiguousCard q={preview.questions.ambiguous.find((x) => x.ref === q.ref)!} busy={busy} onAnswer={onAnswer} />}
        </div>
      ) : (
        <button type="button" className="button button--secondary" onClick={() => onGo(list[list.length - 1]!)}>{t('budget.import.q.review')}</button>
      )}

      {q && (
        <div className="budget-q__nav">
          <button type="button" className="button button--ghost" disabled={at <= 0} onClick={() => onGo(list[at - 1]!)}>
            <Icon name="arrowLeft" size={16} />{t('budget.import.q.prev')}
          </button>
          <button type="button" className="button button--ghost" disabled={at >= list.length - 1} onClick={() => onGo(list[at + 1]!)}>
            {t('budget.import.q.next')}<Icon name="arrowRight" size={16} />
          </button>
        </div>
      )}
    </section>
  );
}

function isUnanswered(p: BudgetPreview, q: QuestionRef): boolean {
  switch (q.kind) {
    case 'hospital': return p.questions.hospital.find((x) => x.prefix === q.ref)?.answer === null;
    case 'discrepancy': return p.questions.discrepancy.find((x) => x.ref === q.ref)?.answer === null;
    case 'ambiguous': return p.questions.ambiguous.find((x) => x.ref === q.ref)?.answer === null;
  }
}

function Status({ answered }: { answered: boolean }) {
  return <span className={answered ? 'budget-badge budget-badge--saving' : 'budget-badge'}>{answered ? t('budget.import.q.answered') : t('budget.import.q.unanswered')}</span>;
}

// --- hastane ---

function HospitalCard({ q, hospitals, busy, onAnswer }: {
  q: HospitalQuestion; hospitals: readonly Hospital[]; busy: boolean; onAnswer: (b: AnswerBody) => void;
}) {
  const uid = useId();
  const value = hospitalChoice(q);
  return (
    <div className="budget-form">
      <div className="budget-panel-head">
        <h4 className="budget-q__title" id={Q_HEADING_ID} tabIndex={-1}>{t('budget.import.q.hospital.title')}</h4>
        <Status answered={q.answer !== null} />
      </div>
      <p>{t('budget.import.q.hospital.body', { prefix: q.prefix })}</p>
      <div className="field">
        <label htmlFor={`${uid}-h`}>{t('budget.import.q.hospital.field')}</label>
        <Select id={`${uid}-h`} value={value} disabled={busy} onChange={(e) => { if (e.target.value) onAnswer(answerBodies.hospital(q.prefix, e.target.value)); }}>
          <option value="">{t('budget.import.q.hospital.choose')}</option>
          {hospitals.map((h) => (
            <option key={h.id} value={h.id}>{h.id === q.suggestion && q.answer === null ? t('budget.import.q.hospital.suggested', { name: h.name }) : h.name}</option>
          ))}
        </Select>
      </div>
      {q.suggestion && q.answer === null && (
        <div className="budget-form__actions">
          <button type="button" className="button button--secondary" disabled={busy} onClick={() => onAnswer(answerBodies.hospital(q.prefix, q.suggestion!))}>
            {t('budget.import.q.hospital.accept', { name: hospitals.find((h) => h.id === q.suggestion)?.name ?? '' })}
          </button>
        </div>
      )}
    </div>
  );
}

// --- fark ---

type Choice = DiscrepancyAnswer['choice'];
const CHOICES: readonly { choice: Choice; label: TrKey }[] = [
  { choice: 'computed', label: 'budget.import.opt.computed' },
  { choice: 'excel', label: 'budget.import.opt.excel' },
  { choice: 'manual', label: 'budget.import.opt.manual' },
  { choice: 'exclude', label: 'budget.import.opt.exclude' },
];

function DiscrepancyCard({ q, currencies, busy, onAnswer }: { q: DiscrepancyQuestion; currencies: readonly Currency[]; busy: boolean; onAnswer: (b: AnswerBody) => void }) {
  const uid = useId();
  const [manualOpen, setManualOpen] = useState(q.answer?.choice === 'manual');
  const chosen: Choice | '' = manualOpen ? 'manual' : q.answer?.choice ?? '';
  const gap = Math.abs(q.computed - (q.excel ?? 0));
  const pick = (c: Choice) => {
    if (c === 'manual') { setManualOpen(true); return; }
    setManualOpen(false);
    onAnswer(answerBodies.discrepancy(q.ref, { choice: c }));
  };
  return (
    <div className="budget-form">
      <div className="budget-panel-head">
        <h4 className="budget-q__title" id={Q_HEADING_ID} tabIndex={-1}>{t('budget.import.q.disc.title')}</h4>
        <Status answered={q.answer !== null} />
      </div>
      <dl className="budget-facts">
        <div className="budget-fact"><dt>{t('budget.import.q.disc.item')}</dt><dd>{q.name}</dd></div>
        <div className="budget-fact"><dt>{t('budget.import.q.disc.prefix')}</dt><dd>{q.hospitalPrefix}</dd></div>
        <div className="budget-fact"><dt>{t('budget.import.q.disc.computed')}</dt><dd className="num">{fmt.money(q.computed)}</dd></div>
        <div className="budget-fact">
          <dt>{t('budget.import.q.disc.excel')}</dt>
          <dd className="num">{q.excel === null ? t('budget.import.q.disc.noExcel') : fmt.money(q.excel)}</dd>
        </div>
        {q.excel !== null && <div className="budget-fact"><dt>{t('budget.import.q.disc.gap')}</dt><dd className="num">{fmt.money(gap)}</dd></div>}
      </dl>
      {q.excel === null && <p className="notice notice--warning" role="note"><Icon name="alert" className="notice__icon" /><span>{t('budget.import.q.disc.excelLost')}</span></p>}
      <fieldset className="budget-choices" disabled={busy}>
        <legend>{t('budget.import.q.disc.choice')}</legend>
        {CHOICES.map(({ choice, label }) => (
          <label key={choice} className="budget-choice">
            <input
              type="radio"
              name={`${uid}-c`}
              checked={chosen === choice}
              disabled={choice === 'excel' && q.excel === null}
              onChange={() => pick(choice)}
            />
            <span>{t(label)}</span>
          </label>
        ))}
      </fieldset>
      {manualOpen && (
        <ManualForm
          currencies={currencies}
          initial={q.answer?.choice === 'manual' ? q.answer.manual : null}
          busy={busy}
          onApply={(manual) => onAnswer(answerBodies.discrepancy(q.ref, { choice: 'manual', manual }))}
        />
      )}
    </div>
  );
}

function ManualForm({ currencies, initial, busy, onApply }: {
  currencies: readonly Currency[];
  initial: Extract<DiscrepancyAnswer, { choice: 'manual' }>['manual'] | null;
  busy: boolean;
  onApply: (m: Extract<DiscrepancyAnswer, { choice: 'manual' }>['manual']) => void;
}) {
  const uid = useId();
  const [currency, setCurrency] = useState<Currency>(initial && currencies.includes(initial.currency) ? initial.currency : 'TRY');
  const [amount, setAmount] = useState(initial ? plainAmount(initial.annualOrig) : '');
  const [month, setMonth] = useState<string>(initial ? String(initial.month) : 'even');
  const [invalid, setInvalid] = useState(false);
  const submit = () => {
    const m = manualFromForm({ currency, amount, month });
    if (m === 'invalid') { setInvalid(true); return; }
    setInvalid(false);
    onApply(m);
  };
  return (
    <div className="budget-form">
      <div className="budget-form__grid">
        <div className="field">
          <label htmlFor={`${uid}-cur`}>{t('budget.import.manual.currency')}</label>
          <Select id={`${uid}-cur`} value={currency} disabled={busy} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {currencies.map((c) => <option key={c} value={c}>{c === 'TRY' ? 'TL' : c}</option>)}
          </Select>
        </div>
        <div className="field">
          <label htmlFor={`${uid}-amt`}>{t('budget.import.manual.amount')}</label>
          <input id={`${uid}-amt`} className="input" inputMode="decimal" autoComplete="off" value={amount} disabled={busy}
            aria-invalid={invalid || undefined} onChange={(e) => { setAmount(e.target.value); setInvalid(false); }} />
        </div>
        <div className="field">
          <label htmlFor={`${uid}-mon`}>{t('budget.import.manual.month')}</label>
          <Select id={`${uid}-mon`} value={month} disabled={busy} onChange={(e) => { setMonth(e.target.value); setInvalid(false); }}>
            <option value="even">{t('budget.import.manual.even')}</option>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={String(i + 1)}>{t('budget.import.manual.monthN', { n: i + 1 })}</option>)}
          </Select>
        </div>
      </div>
      {invalid && <p className="field-error" role="alert">{t('budget.import.manual.invalid')}</p>}
      <div className="budget-form__actions">
        <button type="button" className="button button--primary" disabled={busy} onClick={submit}>{t('budget.import.manual.apply')}</button>
      </div>
    </div>
  );
}

/** Kayıtlı elle tutarı (sent) giriş kutusuna tr-TR biçiminde geri koyar: 3_000_000 → "30.000", 3_050 → "30,5". */
function plainAmount(cents: number): string {
  const whole = Math.floor(cents / 100);
  const frac = cents % 100;
  const w = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return frac === 0 ? w : `${w},${String(frac).padStart(2, '0').replace(/0$/, '')}`;
}

// --- belirsiz eşleşme ---

function AmbiguousCard({ q, busy, onAnswer }: { q: AmbiguousQuestion; busy: boolean; onAnswer: (b: AnswerBody) => void }) {
  const uid = useId();
  const chosen = q.answer;
  return (
    <div className="budget-form">
      <div className="budget-panel-head">
        <h4 className="budget-q__title" id={Q_HEADING_ID} tabIndex={-1}>{t('budget.import.q.amb.title')}</h4>
        <Status answered={q.answer !== null} />
      </div>
      <p>{t('budget.import.q.amb.body', { name: q.name })}</p>
      <fieldset className="budget-choices" disabled={busy}>
        <legend className="sr-only">{t('budget.import.q.amb.title')}</legend>
        {q.candidates.map((c) => (
          <label key={c.id} className="budget-choice">
            <input type="radio" name={`${uid}-a`} checked={chosen === c.id} onChange={() => onAnswer(answerBodies.ambiguous(q.ref, c.id))} />
            <span>{c.name} <span className="budget-muted num">{fmt.money(c.annual)}</span></span>
          </label>
        ))}
        <label className="budget-choice">
          <input type="radio" name={`${uid}-a`} checked={chosen === 'new'} onChange={() => onAnswer(answerBodies.ambiguous(q.ref, 'new'))} />
          <span>{t('budget.import.q.amb.new')}</span>
        </label>
      </fieldset>
    </div>
  );
}
