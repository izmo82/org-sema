// Şema başlığının yanı (/sema): görünüm seçici (canlı ya da bir senaryo), "Yeni senaryo" (yönetici) ve ücret artışı.
// Senaryo açıkken artış senaryonun kalıcı alanıdır (yönetici taslakta düzenler, kullanıcı yalnız okur); canlıdayken
// "artışlı görünüm" anahtarı ve yüzdesi yalnız bellekte tutulur (URL'ye, depoya yazılmaz).
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ManualSplitBadge } from '../allocation/ManualSplitBadge.tsx';
import { Dialog } from '../components/Dialog.tsx';
import type { MenuItem } from '../components/Menu.tsx';
import { Select, Switch } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { liveSearch } from '../components/shellModel.ts';
import { useGuarded } from '../components/Shell.tsx';
import { formatPercentTR, parsePercentTR } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { pickPayrollParams, type ParamsRow } from '../chart/payrollYear.ts';
import { useSession } from '../session.tsx';
import { useScenario } from './ScenarioContext.tsx';
import type { ScenarioListItem } from './data.ts';

const LIVE = '';

function optionLabel(s: ScenarioListItem): string {
  return s.status === 'draft'
    ? t('scenario.option', { name: s.name, n: s.revision })
    : t('scenario.optionClosed', { name: s.name, status: t(`scenario.status.${s.status}`) });
}

/** Yüzde kutusu: yazarken serbest, Enter ya da odak çıkınca doğrulanıp bildirilir. */
function PercentField({ label, value, onCommit, disabled, hint }: {
  label: string; value: number; onCommit: (v: number) => void; disabled?: boolean; hint?: string;
}) {
  const id = useId();
  const errId = useId();
  const [text, setText] = useState(() => formatPercentTR(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(formatPercentTR(value)); setInvalid(false); }, [value]);
  const commit = () => {
    const v = parsePercentTR(text);
    if (v === null) { setInvalid(true); return; }
    setInvalid(false);
    if (v !== value) onCommit(v);
    else setText(formatPercentTR(value));
  };
  return (
    <span className="pct-field">
      <label htmlFor={id} className="pct-field__label">{label}</label>
      <span className="pct-field__box">
        <span className="pct-field__unit" aria-hidden="true">{t('scenario.raiseUnit')}</span>
        <input
          id={id}
          className="pct-field__input num"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errId : undefined}
          title={hint}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); commit(); }
            if (e.key === 'Escape') { setText(formatPercentTR(value)); setInvalid(false); }
          }}
        />
      </span>
      {invalid && <span id={errId} className="pct-field-error" role="alert">{t('scenario.raiseInvalid')}</span>}
    </span>
  );
}

export function CreateScenarioDialog({ open, onClose, paramsRows, create }: {
  open: boolean;
  onClose: () => void;
  paramsRows: readonly ParamsRow[] | undefined;
  create: (b: { name: string; raisePct: number; paramsYear: number }) => Promise<boolean>;
}) {
  const years = (paramsRows ?? []).map((r) => r.year).sort((a, b) => b - a);
  const defaultYear = paramsRows ? pickPayrollParams(paramsRows)?.year ?? years[0] : years[0];
  const [name, setName] = useState('');
  const [year, setYear] = useState<number | undefined>(defaultYear);
  const [raise, setRaise] = useState('0');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameId = useId();
  const yearId = useId();
  const raiseId = useId();
  useEffect(() => {
    if (open) { setName(''); setRaise('0'); setTouched(false); setYear(defaultYear); }
  }, [open, defaultYear]);
  const nameErr = touched && name.trim() === '';
  const pct = parsePercentTR(raise);
  const raiseErr = touched && pct === null;
  const submit = async () => {
    setTouched(true);
    if (name.trim() === '' || pct === null || year === undefined) return;
    setBusy(true);
    const ok = await create({ name: name.trim(), raisePct: pct, paramsYear: year });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('scenario.createTitle')}
      size="sm"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose}>{t('action.cancel')}</button>
          <button type="submit" form={`${nameId}-form`} className="button button--primary" disabled={busy || years.length === 0}>
            {busy ? t('scenario.creating') : t('scenario.create')}
          </button>
        </>
      )}
    >
      {years.length === 0 ? (
        <p>{t('scenario.noParams')}</p>
      ) : (
        <form id={`${nameId}-form`} className="form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <div className="field">
            <label htmlFor={nameId} className="field__label">{t('scenario.name')}</label>
            <input id={nameId} className="input" value={name} maxLength={120} autoComplete="off" aria-invalid={nameErr || undefined} onChange={(e) => setName(e.target.value)} />
            {nameErr && <p className="field-error" role="alert">{t('scenario.nameRequired')}</p>}
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor={yearId} className="field__label">{t('scenario.paramsYear')}</label>
              <Select id={yearId} value={year ?? ''} onChange={(e) => setYear(Number(e.target.value))}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </Select>
            </div>
            <div className="field">
              <label htmlFor={raiseId} className="field__label">{t('scenario.raise')} ({t('scenario.raiseUnit')})</label>
              <input id={raiseId} className="input num" inputMode="decimal" value={raise} aria-invalid={raiseErr || undefined} onChange={(e) => setRaise(e.target.value)} />
              {raiseErr && <p className="field-error" role="alert">{t('scenario.raiseInvalid')}</p>}
            </div>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Telefonda "Düzenle" menüsünden açılan ücret artışı kutusu (geniş ekranda aynı alan başlığın yanında satır içi). */
export function RaiseDialog({ open, onClose, value, onSave }: {
  open: boolean; onClose: () => void; value: number; onSave: (v: number) => Promise<unknown> | void;
}) {
  const id = useId();
  const errId = useId();
  const [text, setText] = useState(() => formatPercentTR(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { if (open) { setText(formatPercentTR(value)); setInvalid(false); } }, [open, value]);
  const submit = () => {
    const v = parsePercentTR(text);
    if (v === null) { setInvalid(true); return; }
    if (v !== value) void onSave(v);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('scenario.raise')}
      size="sm"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose}>{t('action.cancel')}</button>
          <button type="submit" form={`${id}-form`} className="button button--primary">{t('action.save')}</button>
        </>
      )}
    >
      <form id={`${id}-form`} className="form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="field">
          <label htmlFor={id} className="field__label">{t('scenario.raise')} ({t('scenario.raiseUnit')})</label>
          <input
            id={id}
            className="input num"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errId : undefined}
            onChange={(e) => setText(e.target.value)}
          />
          {invalid && <p id={errId} className="field-error" role="alert">{t('scenario.raiseInvalid')}</p>}
        </div>
      </form>
    </Dialog>
  );
}

export function ScenarioSwitcher() {
  const { isAdmin } = useSession();
  const { scenarios, scenario, requestedId, notFound, open, canEdit, setRaise, liveRaise, setLiveRaise, paramsRows, create, shown, liveBase } = useScenario();
  const [creating, setCreating] = useState(false);
  const selectId = useId();
  const value = scenario?.id ?? (requestedId && !notFound ? requestedId : LIVE);
  const drafts = scenarios.filter((s) => s.status === 'draft');
  const closed = scenarios.filter((s) => s.status !== 'draft');
  const listed = new Set(scenarios.map((s) => s.id));
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  // Kaydedilmemiş değişiklik (ör. hastane özetindeki yüzde taslağı) varken senaryo değiştirme ve canlıya dönüş önce sorar
  const guarded = useGuarded();
  const liveTo = { pathname, search: liveSearch(search) };

  return (
    <div className="scenario-switch">
      <span className="scenario-switch__pick">
        <label htmlFor={selectId} className="scenario-switch__label">{t('scenario.selectLabel')}</label>
        <Select id={selectId} className="select--compact" value={value} onChange={(e) => { const v = e.target.value || null; guarded(() => open(v)); }}>
          <option value={LIVE}>{t('scenario.live')}</option>
          {scenario && !listed.has(scenario.id) && <option value={scenario.id}>{scenario.name}</option>}
          {drafts.map((s) => <option key={s.id} value={s.id}>{optionLabel(s)}</option>)}
          {closed.map((s) => <option key={s.id} value={s.id}>{optionLabel(s)}</option>)}
        </Select>
      </span>
      {/* Senaryodan tek dokunuşla çıkış (her iki rol, telefonda da görünür): yalnız senaryo düşer, filtre kalır */}
      {(scenario || requestedId) && (
        <Link
          className="button button--ghost button--sm scenario-switch__live"
          to={liveTo}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            guarded(() => { void navigate(liveTo); });
          }}
        >
          <Icon name="arrowLeft" size={16} />
          {t('scenario.backToLive')}
        </Link>
      )}
      {isAdmin && (
        <button type="button" className={scenario ? 'button button--ghost button--sm phone-fold' : 'button button--ghost button--sm'} onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} />
          {t('scenario.new')}
        </button>
      )}
      {scenario ? (
        canEdit ? (
          <span className="phone-fold">
            <PercentField label={t('scenario.raise')} value={scenario.raisePct} onCommit={(v) => { void setRaise(v); }} />
          </span>
        ) : (
          <span className="scenario-switch__raise">{t('scenario.raiseValue', { pct: formatPercentTR(scenario.raisePct) })}</span>
        )
      ) : (
        <span className="scenario-switch__live-raise">
          <Switch
            label={t('scenario.raiseView')}
            checked={liveRaise.on}
            title={t('scenario.raiseViewHint')}
            onChange={(e) => setLiveRaise({ ...liveRaise, on: e.target.checked })}
          />
          {liveRaise.on && (
            <PercentField
              label={t('scenario.raise')}
              value={liveRaise.pct}
              hint={t('scenario.raiseViewHint')}
              onCommit={(v) => setLiveRaise({ on: true, pct: v })}
            />
          )}
        </span>
      )}
      <ManualSplitBadge side={shown ?? liveBase} />
      {isAdmin && <CreateScenarioDialog open={creating} onClose={() => setCreating(false)} paramsRows={paramsRows} create={create} />}
    </div>
  );
}


/**
 * Telefonda (≤720) ScenarioSwitcher senaryodayken "Yeni senaryo" ve ücret artışı alanını katlar (.phone-fold). Şema
 * onları kendi "Düzenle" menüsünde taşır; şema dışındaki ekranlar (hastaneler, liste) aynı komutları aynı sırayla, aynı
 * iletişim kutularıyla ve aynı yetkiyle (yönetici; artış yalnız düzenlenebilir taslakta) bu kancadan alır.
 */
export function useScenarioPhoneCommands(): { items: MenuItem[]; dialogs: ReactNode } {
  const { isAdmin } = useSession();
  const { scenario, canEdit, setRaise, paramsRows, create } = useScenario();
  const [dialog, setDialog] = useState<'create' | 'raise' | null>(null);
  const items: MenuItem[] = [];
  if (!scenario || !isAdmin) return { items, dialogs: null };
  items.push({ key: 'create', label: t('scenario.new'), icon: 'plus', onSelect: () => setDialog('create') });
  if (canEdit) items.push({ key: 'raise', label: t('scenario.raiseValue', { pct: formatPercentTR(scenario.raisePct) }), onSelect: () => setDialog('raise') });
  const dialogs = (
    <>
      <CreateScenarioDialog open={dialog === 'create'} onClose={() => setDialog(null)} paramsRows={paramsRows} create={create} />
      {canEdit && <RaiseDialog open={dialog === 'raise'} onClose={() => setDialog(null)} value={scenario.raisePct} onSave={(v) => setRaise(v)} />}
    </>
  );
  return { items, dialogs };
}
