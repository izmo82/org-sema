// Kalem ayrıntı paneli (ortak <Panel>: odak hapsi/dönüşü, Esc, ≥1280 px'te içeriği iter). İçerik: özet, ek bilgiler (Excel
// başlıkları olduğu gibi), 12 ay tutar (orijinal para birimi ve TL), tutar kararı ve izi, dağıtım. Yönetici ayrıca: firma,
// Tip 1, Tip 2 (öneri listeli metin; Excel'deki değer yazılı, "Excel değerine dön"), tasarruf hedefi, tutar kararı (fark
// kararı: hesaplanan / Excel TL / elle / çıkar; çıkarılanda "Toplama geri al") ve "Dağıtıma al". Kullanıcı rolünde hepsi
// salt okunur: hiçbir düzenleme alanı ya da düğme çizilmez. Yazmalar useBudgetWrites ile (CSRF, geçersiz kılma, `err.<kod>`).
import { annual, type BudgetItem, type Currency, type Hospital, type Id, type ViewRow } from '@os/domain';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Panel, Select } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t, type TrKey } from '../i18n/tr.ts';
import { ItemBadges } from './ItemTable.tsx';
import { useBudgetVersions } from './data.ts';
import { decisionTrace, isNoopDecision, parseManualInput, parseSavingInput, type AmountChoice } from './itemModel.ts';
import { useBudgetWrites } from './useBudgetWrites.ts';

const CURRENCIES: readonly Currency[] = ['TRY', 'USD', 'EUR', 'GBP'];
const monthFmt = new Intl.DateTimeFormat('tr-TR', { month: 'long', timeZone: 'UTC' });
const monthName = (i: number) => monthFmt.format(new Date(Date.UTC(2027, i, 1)));
const origFmts = new Map<Currency, Intl.NumberFormat>();
/** Orijinal para birimi tutarı (sent): ₺, $, €, £ biçimi. */
function origMoney(cents: number, currency: Currency): string {
  if (!Number.isSafeInteger(cents)) return '—';
  let f = origFmts.get(currency);
  if (!f) {
    f = new Intl.NumberFormat('tr-TR', { style: 'currency', currency });
    origFmts.set(currency, f);
  }
  return f.format(cents / 100);
}
const decimalFmt = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Alan metni: 123456 sent → "1.234,56" (parseMoneyTR'nin okuduğu biçim). */
const centsText = (cents: number) => decimalFmt.format(cents / 100);

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="budget-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="budget-panel-section" aria-labelledby={id}>
      <h3 id={id} className="budget-panel-section__title">{title}</h3>
      {children}
    </section>
  );
}

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="field-error" role="alert">{message}</p>;
}

/** Firma, Tip 1, Tip 2: yönetici düzenler (Excel'in üstüne yazar), herkes görür. */
function Classify({ item, year, admin, suggestions }: {
  item: BudgetItem; year: number; admin: boolean;
  suggestions: { tip1: string[]; tip2: string[]; vendor: string[] };
}) {
  const uid = useId();
  const w = useBudgetWrites(year);
  const [tip1, setTip1] = useState(item.tip1);
  const [tip2, setTip2] = useState(item.tip2);
  const [vendor, setVendor] = useState(item.vendor ?? '');
  useEffect(() => setTip1(item.tip1), [item.tip1]);
  useEffect(() => setTip2(item.tip2), [item.tip2]);
  useEffect(() => setVendor(item.vendor ?? ''), [item.vendor]);

  const rows: { key: 'tip1' | 'tip2' | 'vendor'; label: TrKey; value: string; set: (v: string) => void; current: string; source: string; list: string[] }[] = [
    { key: 'tip1', label: 'budget.col.tip1', value: tip1, set: setTip1, current: item.tip1, source: item.tip1Source, list: suggestions.tip1 },
    { key: 'tip2', label: 'budget.col.tip2', value: tip2, set: setTip2, current: item.tip2, source: item.tip2Source, list: suggestions.tip2 },
    { key: 'vendor', label: 'budget.col.vendor', value: vendor, set: setVendor, current: item.vendor ?? '', source: item.vendorSource ?? '', list: suggestions.vendor },
  ];
  const changed = rows.filter((r) => r.value.trim() !== '' && r.value.trim() !== r.current);

  if (!admin) {
    return (
      <dl className="budget-facts">
        {rows.map((r) => (
          <Fact key={r.key} label={t(r.label)}>
            {r.current || (r.key === 'vendor' ? t('budget.unknownVendor') : '—')}
            {r.current !== r.source && <span className="budget-excel">{t('budget.panel.excelValue', { value: r.source || t('budget.unknownVendor') })}</span>}
          </Fact>
        ))}
      </dl>
    );
  }
  const submit = () => {
    const body: Record<string, string> = {};
    for (const r of changed) body[r.key] = r.value.trim();
    void w.patchItem(item.id, body);
  };
  return (
    <form className="budget-form" onSubmit={(e) => { e.preventDefault(); if (changed.length > 0) submit(); }}>
      {rows.map((r) => (
        <div className="field" key={r.key}>
          <label htmlFor={`${uid}-${r.key}`}>{t(r.label)}</label>
          <div className="budget-form__row">
            <input
              id={`${uid}-${r.key}`}
              className="input"
              list={`${uid}-${r.key}-list`}
              value={r.value}
              maxLength={200}
              autoComplete="off"
              placeholder={r.key === 'vendor' ? t('budget.unknownVendor') : undefined}
              onChange={(e) => r.set(e.target.value)}
            />
            {r.current !== r.source && (
              <button type="button" className="button button--ghost button--sm" disabled={w.busy} onClick={() => { void w.patchItem(item.id, { [r.key]: null }); }}>
                {t('budget.panel.revert')}
              </button>
            )}
          </div>
          <datalist id={`${uid}-${r.key}-list`}>{r.list.map((s) => <option key={s} value={s} />)}</datalist>
          {r.current !== r.source && (
            <p className="field-hint">{t('budget.panel.excelValue', { value: r.source || t('budget.unknownVendor') })}</p>
          )}
        </div>
      ))}
      <ErrorLine message={w.error} />
      <div className="budget-form__actions">
        <button type="submit" className="button button--primary button--sm" disabled={w.busy || changed.length === 0}>{t('action.save')}</button>
      </div>
    </form>
  );
}

/** 12 ay tutar tablosu: orijinal para birimi ve TL. Çıkarılan kalemde hesaplanan değerler (toplama girmez). */
function MonthsTable({ item }: { item: BudgetItem }) {
  const excluded = item.amountSource === 'excluded';
  const tl = excluded ? item.monthlyComputed : item.monthly;
  return (
    <>
      {excluded && <p className="field-hint">{t('budget.panel.excludedMonths')}</p>}
      <table className="table budget-months">
        <caption className="sr-only">{t('budget.panel.months')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('budget.panel.month')}</th>
            <th scope="col" className="num">{t('budget.panel.orig', { currency: item.currency })}</th>
            <th scope="col" className="num">{t('budget.panel.tl')}</th>
          </tr>
        </thead>
        <tbody>
          {tl.map((v, i) => (
            <tr key={i}>
              <th scope="row">{monthName(i)}</th>
              <td className="num">{origMoney(item.monthlyOrig[i] ?? 0, item.currency)}</td>
              <td className="num">{fmt.money(v)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="list-total">
            <th scope="row">{t('budget.panel.sum')}</th>
            <td className="num">{origMoney(annual(item.monthlyOrig), item.currency)}</td>
            <td className="num">{fmt.money(annual(tl))}</td>
          </tr>
        </tfoot>
      </table>
    </>
  );
}

/** Tutar kararı: geçerli karar ve izi; yönetici değiştirebilir (çıkarılanda yalnız "Toplama geri al"). */
function Decision({ item, year, admin }: { item: BudgetItem; year: number; admin: boolean }) {
  const uid = useId();
  const w = useBudgetWrites(year);
  const excluded = item.amountSource === 'excluded';
  const current: AmountChoice = item.amountSource === 'excluded' ? 'computed' : item.amountSource;
  const [choice, setChoice] = useState<AmountChoice>(current);
  const [cur, setCur] = useState<Currency>(item.manual?.currency ?? item.currency);
  const [amount, setAmount] = useState(item.manual ? centsText(item.manual.annualOrig) : '');
  const [month, setMonth] = useState(item.manual ? String(item.manual.month) : 'even');
  const [error, setError] = useState<TrKey | null>(null);
  // Yazmadan sonra (ya da kalem değişince) seçim geçerli karara döner: "Toplama geri al"dan sonra eski seçim yeniden çıkarmasın
  const manualSig = item.manual ? `${item.manual.currency}|${item.manual.annualOrig}|${item.manual.month}` : '';
  useEffect(() => {
    setChoice(current);
    setCur(item.manual?.currency ?? item.currency);
    setAmount(item.manual ? centsText(item.manual.annualOrig) : '');
    setMonth(item.manual ? String(item.manual.month) : 'even');
    setError(null);
    // yalnız kayıtlı karar değişince (arka plan yenilemesi yazılanı silmesin)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.amountSource, manualSig, item.currency]);
  const versions = useBudgetVersions(year);
  const trace = decisionTrace(item, versions.data ?? []);
  const parsedManual = choice === 'manual' ? parseManualInput(cur, amount, month) : null;
  const noop = isNoopDecision(item, choice, parsedManual && parsedManual.ok ? parsedManual.value : null);
  const apply = () => {
    setError(null);
    if (choice === 'manual') {
      const p = parseManualInput(cur, amount, month);
      if (!p.ok) { setError(p.error); return; }
      void w.setAmount(item.id, 'manual', p.value);
      return;
    }
    void w.setAmount(item.id, choice);
  };
  const excelTotal = item.excelMonthly ? annual(item.excelMonthly) : null;
  return (
    <div className="budget-decision">
      <dl className="budget-facts">
        <Fact label={t('budget.panel.decision')}>{t(`budget.source.${item.amountSource}`)}</Fact>
        <Fact label={t('budget.panel.decisionTrace')}>
          {trace.version ? t(trace.key, { label: trace.version.label, date: fmt.date(trace.version.committedAt) }) : t(trace.key)}
        </Fact>
        {item.manual && (
          <Fact label={t('budget.source.manual')}>
            {t('budget.panel.manualLine', {
              amount: origMoney(item.manual.annualOrig, item.manual.currency),
              month: item.manual.month === 'even' ? t('budget.panel.monthEven') : monthName(item.manual.month - 1),
            })}
          </Fact>
        )}
        <Fact label={t('budget.source.computed')}>{fmt.money(annual(item.monthlyComputed))}</Fact>
        <Fact label={t('budget.source.excel')}>{excelTotal === null ? t('budget.panel.noExcel') : fmt.money(excelTotal)}</Fact>
      </dl>
      {admin && excluded && (
        <div className="budget-form__actions">
          <button type="button" className="button button--secondary button--sm" disabled={w.busy} onClick={() => { void w.setAmount(item.id, 'restore'); }}>
            <Icon name="undo" size={16} />{t('budget.panel.restore')}
          </button>
        </div>
      )}
      {admin && !excluded && (
        <div className="budget-form">
          <div className="field">
            <label htmlFor={`${uid}-choice`}>{t('budget.panel.changeDecision')}</label>
            <Select id={`${uid}-choice`} value={choice} onChange={(e) => { setChoice(e.target.value as AmountChoice); setError(null); }}>
              <option value="computed">{t('budget.source.computed')}</option>
              <option value="excel" disabled={item.excelMonthly === null}>{t('budget.source.excel')}</option>
              <option value="manual">{t('budget.source.manual')}</option>
              <option value="exclude">{t('budget.panel.exclude')}</option>
            </Select>
          </div>
          {choice === 'manual' && (
            <div className="budget-form__grid">
              <div className="field">
                <label htmlFor={`${uid}-cur`}>{t('budget.col.currency')}</label>
                <Select id={`${uid}-cur`} value={cur} onChange={(e) => setCur(e.target.value as Currency)}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </div>
              <div className="field">
                <label htmlFor={`${uid}-amt`}>{t('budget.panel.annualOrig')}</label>
                <input id={`${uid}-amt`} className="input" inputMode="decimal" value={amount} autoComplete="off" onChange={(e) => setAmount(e.target.value)} aria-invalid={error !== null || undefined} />
              </div>
              <div className="field">
                <label htmlFor={`${uid}-mon`}>{t('budget.panel.month')}</label>
                <Select id={`${uid}-mon`} value={month} onChange={(e) => setMonth(e.target.value)}>
                  <option value="even">{t('budget.panel.monthEven')}</option>
                  {Array.from({ length: 12 }, (_, i) => <option key={i} value={String(i + 1)}>{monthName(i)}</option>)}
                </Select>
              </div>
            </div>
          )}
          {error && <p className="field-error" role="alert">{t(error)}</p>}
          <ErrorLine message={w.error} />
          <div className="budget-form__actions">
            <button type="button" className="button button--primary button--sm" disabled={w.busy || noop} onClick={apply}>{t('budget.panel.apply')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Tasarruf hedefi: tutar (₺) ya da yüzde; dağıtımdan sonra uygulanır (tasarruf sekmesinde ayrıntılı). */
function SavingEditor({ item, row, year, admin }: { item: BudgetItem; row: ViewRow | null; year: number; admin: boolean }) {
  const uid = useId();
  const w = useBudgetWrites(year);
  const s = item.saving;
  const [mode, setMode] = useState<'amount' | 'percent'>(s?.mode ?? 'amount');
  const initial = s ? (s.mode === 'amount' ? centsText(s.value) : fmt.pct(s.value).replace('%', '')) : '';
  const [text, setText] = useState(initial);
  const [error, setError] = useState<TrKey | null>(null);
  useEffect(() => { setMode(s?.mode ?? 'amount'); setText(initial); }, [s?.mode, s?.value, initial]);
  const excluded = item.amountSource === 'excluded';
  const current = !s ? t('budget.panel.noSaving') : s.mode === 'amount' ? fmt.money(s.value) : `%${fmt.pct(s.value).replace('%', '')}`;
  if (!admin || excluded) {
    return (
      <dl className="budget-facts">
        <Fact label={t('budget.panel.savingTarget')}>{current}</Fact>
        {s && row && row.saving > 0 && <Fact label={t('budget.panel.savingAnnual')}>{fmt.money(row.saving)}</Fact>}
      </dl>
    );
  }
  const save = () => {
    const p = parseSavingInput(mode, text, annual(item.monthly));
    if (!p.ok) { setError(p.error); return; }
    setError(null);
    void w.setSaving(item.id, p.value);
  };
  return (
    <div className="budget-form">
      {s && (
        <dl className="budget-facts">
          <Fact label={t('budget.panel.savingTarget')}>{current}</Fact>
          {row && row.saving > 0 && <Fact label={t('budget.panel.savingAnnual')}>{fmt.money(row.saving)}</Fact>}
        </dl>
      )}
      <div className="budget-form__grid budget-form__grid--saving">
        <div className="field">
          <label htmlFor={`${uid}-mode`}>{t('budget.panel.savingMode')}</label>
          <Select id={`${uid}-mode`} value={mode} onChange={(e) => { setMode(e.target.value as 'amount' | 'percent'); setError(null); }}>
            <option value="amount">{t('budget.panel.savingAmount')}</option>
            <option value="percent">{t('budget.panel.savingPercent')}</option>
          </Select>
        </div>
        <div className="field">
          <label htmlFor={`${uid}-val`}>{t('budget.panel.savingValue')}</label>
          <input id={`${uid}-val`} className="input" inputMode="decimal" value={text} autoComplete="off" onChange={(e) => setText(e.target.value)} aria-invalid={error !== null || undefined} />
        </div>
      </div>
      {error && <p className="field-error" role="alert">{t(error)}</p>}
      <ErrorLine message={w.error} />
      <div className="budget-form__actions">
        {s && <button type="button" className="button button--ghost button--sm" disabled={w.busy} onClick={() => { void w.clearSaving(item.id); }}>{t('budget.panel.savingClear')}</button>}
        <button type="button" className="button button--primary button--sm" disabled={w.busy || text.trim() === ''} onClick={save}>{t('action.save')}</button>
      </div>
    </div>
  );
}

export function ItemPanel({ item, row, year, hospitals, admin, suggestions, onClose, onAllocate }: {
  item: BudgetItem;
  /** Listedeki satır (hastane seçimi ve dağıtım payı); süzgeç dışında kalan kalemde null. */
  row: ViewRow | null;
  year: number;
  hospitals: readonly Pick<Hospital, 'id' | 'name'>[];
  admin: boolean;
  suggestions: { tip1: string[]; tip2: string[]; vendor: string[] };
  onClose: () => void;
  onAllocate: (id: Id) => void;
}) {
  const name = (id: Id) => hospitals.find((h) => h.id === id)?.name ?? t('budget.panel.unknownHospital');
  const details = Object.entries(item.details);
  const total = annual(item.monthly);
  const excluded = item.amountSource === 'excluded';
  return (
    <Panel title={item.name} onClose={onClose} className="budget-item-panel">
      <div key={item.id} className="budget-panel-body">
        <div className="budget-panel-head">
          <span className="budget-panel-kind">{t(`budget.tab.${item.kind}`)}</span>
          {row && <ItemBadges row={row} />}
        </div>

        <Section title={t('budget.panel.summary')}>
          <dl className="budget-facts">
            <Fact label={t('budget.col.hospital')}>{name(item.hospitalId)}{item.subLabel ? ` · ${item.subLabel}` : ''}</Fact>
            <Fact label={t('budget.panel.sheetGroup')}>{item.sheetGroup || '—'}</Fact>
            <Fact label={t('budget.panel.costCenter')}>{item.costCenter || '—'}</Fact>
            <Fact label={t('budget.col.priority')}>{item.priority ?? '—'}</Fact>
            {item.kind === 'opex' && <Fact label={t('budget.col.runGrow')}>{item.runGrow ?? '—'}</Fact>}
            <Fact label={t('budget.col.currency')}>{item.currency}</Fact>
            <Fact label={t('fmt.annualCost')}>{excluded ? t('budget.badge.excluded') : fmt.money(total)}</Fact>
            {row?.incoming && row.shareBp !== null && (
              <Fact label={t('budget.panel.shareAmount', { pct: fmt.pct(row.shareBp) })}>{fmt.money(annual(row.monthly))}</Fact>
            )}
          </dl>
        </Section>

        <Section title={t('budget.panel.classify')}>
          <Classify item={item} year={year} admin={admin} suggestions={suggestions} />
        </Section>

        <Section title={t('budget.panel.amount')}>
          <MonthsTable item={item} />
          <Decision item={item} year={year} admin={admin} />
        </Section>

        <Section title={t('budget.panel.saving')}>
          <SavingEditor item={item} row={row} year={year} admin={admin} />
        </Section>

        <Section title={t('budget.panel.allocation')}>
          {item.allocation ? (
            <ul className="budget-alloc">
              {item.allocation.map((a) => (
                <li key={a.hospitalId}><span>{name(a.hospitalId)}</span><span className="num">{fmt.pct(a.bp)}</span></li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">{t('budget.panel.noAllocation')}</p>
          )}
          {admin && (
            <div className="budget-form__actions">
              <button type="button" className="button button--secondary button--sm" disabled={excluded} onClick={() => onAllocate(item.id)}>
                <Icon name="distribute" size={16} />{item.allocation ? t('budget.panel.allocateEdit') : t('budget.panel.allocate')}
              </button>
            </div>
          )}
          {admin && excluded && <p className="field-hint">{t('err.itemExcluded')}</p>}
        </Section>

        {details.length > 0 && (
          <Section title={t('budget.panel.details')}>
            <dl className="budget-facts">
              {details.map(([k, v]) => <Fact key={k} label={k}>{v}</Fact>)}
            </dl>
          </Section>
        )}
      </div>
    </Panel>
  );
}
