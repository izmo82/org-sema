// Pano sekmesi (tasarım 12.1): sayı kutuları, CEO cümlesi ve CEO'nun altı sorusu için çubuklar; her çubuk bir tıkla ilgili
// listeye gider (dashboardModel.drillTo; adreste tutar yok). "Mevcut / Tasarruflu" anahtarı yalnız tasarruf hedefi varken
// çıkar ve bütün kutu ve grafikleri değiştirir (boolean; tutar taşımaz). Hastane başına çubuk yalnız "Tümü" seçiliyken.
// Personel kutusu: yükleme hatasında hata ve "Yeniden dene" (noPersonnel yalnız veri yüklendi ve parametre yokken).
import { dashboard, viewRows, type BudgetItem, type BudgetKind, type Hospital, type Id } from '@os/domain';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Empty, Switch, TableWrap } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt, formatPercentTR, parsePercentTR, rdPct, fte } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { BarRows, Legend, MonthlyColumns, type BarRowData, type BarSegment } from './Bars.tsx';
import {
  drillTo, hospitalBars, knownVendors, personnelPart, tiles, unknownVendorSplit, type PersonnelPart, type Tile,
} from './dashboardModel.ts';
import type { PersonnelRow } from './personnel.ts';
import { budgetUrl } from './urlState.ts';
import { useBudgetWrites } from './useBudgetWrites.ts';

/** Personel satırının durumu: yüklenemedi (hata + yeniden dene), parametre yok, ya da hesaplandı. */
export type PersonnelState =
  | { kind: 'ok'; row: PersonnelRow }
  | { kind: 'none' }
  | { kind: 'error'; message: string; retry: () => void };

const pctFmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });

export function Dashboard({ year, items, hospitals, hospitalIds, personnel, hasVersion, savingsOn, onSavingsOn, onNavigate }: {
  year: number;
  items: readonly BudgetItem[];
  hospitals: readonly Pick<Hospital, 'id' | 'name'>[];
  hospitalIds: readonly Id[];
  personnel: PersonnelState;
  hasVersion: boolean;
  savingsOn: boolean;
  onSavingsOn: (on: boolean) => void;
  /** Adrese git (geçmişe eklenir): '?sekme=…' arama dizesi. */
  onNavigate: (search: string) => void;
}) {
  const row = personnel.kind === 'ok' ? personnel.row : null;
  const part = useMemo(() => personnelPart(row, hospitalIds), [row, hospitalIds]);
  const viewRowsList = useMemo(() => viewRows(items, hospitalIds, savingsOn), [items, hospitalIds, savingsOn]);
  const d = useMemo(() => dashboard(viewRowsList, { topN: 10, vendorTopN: 11 }), [viewRowsList]);
  const names = useMemo(() => new Map(hospitals.map((h) => [h.id, h.name])), [hospitals]);
  const hasTarget = d.savingTarget > 0;
  // hedef yokken (ör. seçim değişti) anahtar kapalı sayılır; zaten hiçbir tutar kesilmemiştir
  const on = savingsOn && hasTarget;
  const ts = useMemo(() => tiles(d, part, on), [d, part, on]);

  if (!hasVersion) {
    return (
      <div className="budget-pano">
        <TileGrid>
          <PersonnelTile year={year} personnel={personnel} part={part} tile={null} />
        </TileGrid>
        <Empty title={t('budget.empty')} />
      </div>
    );
  }

  const go = (search: string) => () => onNavigate(search);
  const barName = (name: string, total: number) => t('budget.pano.bar', { name, amount: fmt.money(total) });

  const tipRows = (kind: 'tip1' | 'tip2'): BarRowData[] =>
    (kind === 'tip1' ? d.byTip1 : d.byTip2).map((r) => ({
      key: r.key,
      label: r.key || t('budget.uncategorized'),
      segments: [{ color: kind === 'tip1' ? 'opex' : 'capex', value: r.total }],
      total: r.total,
      name: barName(r.key || t('budget.uncategorized'), r.total),
      onActivate: go(drillTo(kind, r.key, { hospitalIds })),
    }));

  // Firma çubuğu iki parçadır (OPEX, CAPEX); her parça kendi türünün listesine gider ve tutarı o listenin toplamıdır
  const vendorParts = (vendor: string | null, name: string, opex: number, capex: number): BarSegment[] => ([
    ['opex', opex], ['capex', capex],
  ] as const).map(([kind, value]) => ({
    color: kind,
    value,
    name: t('budget.pano.barVendorPart', { name, kind: t(`budget.tab.${kind}`), amount: fmt.money(value) }),
    onActivate: go(drillTo('vendor', vendor, { hospitalIds, tab: kind })),
  }));
  const vendorRows: BarRowData[] = knownVendors(d, 10).map((r) => ({
    key: `v:${r.key}`,
    label: r.key,
    segments: vendorParts(r.key, r.key, r.opex, r.capex),
    total: r.total,
    name: barName(r.key, r.total),
  }));
  const unknown = unknownVendorSplit(viewRowsList);
  if (unknown.opex + unknown.capex > 0) {
    const unknownName = `${t('budget.unknownVendor')} (${t('budget.pano.unknownVendorNote')})`;
    vendorRows.push({
      key: 'v:unknown',
      label: t('budget.unknownVendor'),
      note: t('budget.pano.unknownVendorNote'),
      segments: vendorParts(null, unknownName, unknown.opex, unknown.capex),
      total: unknown.opex + unknown.capex,
      name: barName(unknownName, unknown.opex + unknown.capex),
    });
  }

  const showHospitals = hospitalIds.length === 0;
  const hospitalRows: BarRowData[] = showHospitals
    ? hospitalBars(items, hospitals, row, on).map((b) => {
      const incoming = b.opex.incoming + b.capex.incoming;
      return {
        key: b.id,
        label: b.name,
        segments: [
          { color: 'opex', value: b.opex.own },
          { color: 'opex', value: b.opex.incoming, hatched: true },
          { color: 'capex', value: b.capex.own },
          { color: 'capex', value: b.capex.incoming, hatched: true },
          { color: 'personnel', value: b.personnel },
        ],
        total: b.total,
        name: [
          t('budget.pano.barHospital', {
            name: b.name, amount: fmt.money(b.total),
            opex: fmt.money(b.opex.own + b.opex.incoming), capex: fmt.money(b.capex.own + b.capex.incoming), personnel: fmt.money(b.personnel),
          }),
          incoming > 0 ? t('budget.pano.barIncoming', { amount: fmt.money(incoming) }) : '',
          t('budget.pano.barNarrow'),
        ].filter(Boolean).join(' '),
        onActivate: go(budgetUrl({ tab: 'pano', hospitalIds: [b.id] })),
      };
    })
    : [];

  return (
    <div className="budget-pano">
      {hasTarget && (
        <div className="pano-switch">
          <Switch label={t('budget.pano.savingsSwitch')} checked={on} onChange={(e) => onSavingsOn(e.target.checked)} />
          <span className="budget-muted" role="status">{on ? t('budget.pano.showingSaved') : t('budget.pano.showingCurrent')}</span>
          {on && <span className="budget-muted">{t('budget.pano.savingsNote')}</span>}
        </div>
      )}

      <TileGrid>
        {ts.map((tile) => tile.id === 'personnel'
          ? <PersonnelTile key={tile.id} year={year} personnel={personnel} part={part} tile={tile} />
          : <MoneyTile key={tile.id} tile={tile} />)}
      </TileGrid>

      {row?.headline && hospitalIds.length === 0 && (
        <p className="sum-rd-headline" title={fmt.money(row.headline.annual)}>
          {t('rd.headline', { pct: rdPct(row.headline.shareBp), fte: fte(row.headline.fteBp), cost: fmt.moneyCompact(row.headline.annual) })}
        </p>
      )}

      <p className="budget-muted">{t('budget.pano.drillHint')}</p>

      <div className="pano-grid">
        <Section title={t('budget.pano.byTip1')} empty={d.byTip1.length === 0 ? t('budget.pano.noOpex') : null}>
          <BarRows rows={tipRows('tip1')} label={t('budget.pano.byTip1')} />
        </Section>
        <Section title={t('budget.pano.byTip2')} empty={d.byTip2.length === 0 ? t('budget.pano.noCapex') : null}>
          <BarRows rows={tipRows('tip2')} label={t('budget.pano.byTip2')} />
        </Section>
        <Section title={t('budget.pano.byVendor')} empty={vendorRows.length === 0 ? t('budget.pano.noVendors') : null}>
          <Legend colors={['opex', 'capex']} />
          <BarRows rows={vendorRows} label={t('budget.pano.byVendor')} />
        </Section>
        <Section title={t('budget.pano.monthly')} empty={d.opex + d.capex === 0 ? t('budget.pano.noItems') : null}>
          <Legend colors={['opex', 'capex']} />
          <MonthlyColumns opex={d.monthly.opex} capex={d.monthly.capex} />
        </Section>
      </div>

      <Section title={t('budget.pano.top')} empty={d.top.length === 0 ? t('budget.pano.noItems') : null} wide>
        <TableWrap label={t('budget.pano.top')}>
          <table className="table budget-table" aria-label={t('budget.pano.top')}>
            <thead>
              <tr>
                <th scope="col">{t('budget.col.name')}</th>
                <th scope="col">{t('budget.col.hospital')}</th>
                <th scope="col">{t('budget.pano.colKind')}</th>
                <th scope="col">{t('budget.pano.colCategory')}</th>
                <th scope="col">{t('budget.col.vendor')}</th>
                <th scope="col" className="num">{t('fmt.annualCost')}</th>
              </tr>
            </thead>
            <tbody>
              {d.top.map((r) => {
                const i = r.item;
                const sum = r.monthly.reduce((a, b) => a + b, 0);
                const kind: BudgetKind = i.kind;
                return (
                  <tr key={i.id}>
                    <th scope="row" className="budget-table__name">
                      <button
                        type="button"
                        className="pano-link"
                        aria-label={barName(i.name, sum)}
                        onClick={go(drillTo('item', i.id, { hospitalIds, tab: kind }))}
                      >{i.name}</button>
                    </th>
                    <td className="list-wrap">{names.get(i.hospitalId) ?? t('budget.panel.unknownHospital')}</td>
                    <td>{t(`budget.tab.${kind}`)}</td>
                    <td className="list-wrap">{(kind === 'opex' ? i.tip1 : i.tip2) || '—'}</td>
                    <td className="list-wrap">{i.vendor ?? <span className="budget-muted">{t('budget.unknownVendor')}</span>}</td>
                    <td className="num"><span title={fmt.money(sum)}>{fmt.moneyWhole(sum)}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Section>

      {showHospitals && (
        <Section title={t('budget.pano.byHospital')} empty={hospitalRows.length === 0 ? t('budget.pano.noHospitals') : null} wide>
          <Legend colors={['opex', 'capex', 'personnel']} hatched />
          <BarRows rows={hospitalRows} label={t('budget.pano.byHospital')} />
          <p className="budget-muted">{t('budget.pano.hospitalNote')}</p>
        </Section>
      )}
    </div>
  );
}

function TileGrid({ children }: { children: React.ReactNode }) {
  return <div className="pano-tiles" role="group" aria-label={t('budget.pano.tiles')}>{children}</div>;
}

function Section({ title, empty, wide, children }: { title: string; empty: string | null; wide?: boolean; children: React.ReactNode }) {
  const id = useId();
  return (
    <section className={wide ? 'pano-section pano-section--wide' : 'pano-section'} aria-labelledby={id}>
      <h2 id={id} className="budget-card__title">{title}</h2>
      {empty ? <p className="budget-muted">{empty}</p> : children}
    </section>
  );
}

const TILE_TITLE = {
  total: 'budget.pano.tile.total', opex: 'budget.pano.tile.opex', capex: 'budget.pano.tile.capex',
  allocated: 'budget.pano.tile.allocated', saving: 'budget.pano.tile.saving',
} as const;

function MoneyTile({ tile }: { tile: Tile }) {
  const id = useId();
  const key = tile.id === 'personnel' ? 'budget.pano.tile.total' : TILE_TITLE[tile.id];
  return (
    <section className="budget-card pano-tile" aria-labelledby={id}>
      <h2 id={id} className="budget-card__title">
        {(tile.id === 'opex' || tile.id === 'capex') && <span className={`budget-swatch budget-swatch--${tile.id}`} aria-hidden="true" />}
        {t(key)}
      </h2>
      <p className="budget-card__value" title={tile.value === null ? undefined : fmt.money(tile.value)}>
        {tile.value === null ? '—' : fmt.moneyCompact(tile.value)}
      </p>
      {tile.id === 'total' && <p className="budget-card__caption">{t('fmt.annualCost')}</p>}
      {tile.note === 'excludesPersonnel' && <p className="budget-card__note">{t('budget.pano.excludesPersonnel')}</p>}
      {tile.id === 'saving' && tile.sub !== null && (
        <p className="budget-card__note" title={fmt.money(tile.sub)}>{t('budget.pano.savingTotal', { amount: fmt.moneyCompact(tile.sub) })}</p>
      )}
    </section>
  );
}

/** Personel kutusu: değer, ARGE, tahmin notu, yönetici için "Artış %" alanı; yükleme hatasında hata ve yeniden dene. */
function PersonnelTile({ year, personnel, part, tile }: { year: number; personnel: PersonnelState; part: PersonnelPart | null; tile: Tile | null }) {
  const id = useId();
  const { isAdmin } = useSession();
  const row = personnel.kind === 'ok' ? personnel.row : null;
  const value = tile ? tile.value : part?.annual ?? null;
  return (
    <section className="budget-card pano-tile" aria-labelledby={id}>
      <h2 id={id} className="budget-card__title">
        <span className="budget-swatch budget-swatch--personnel" aria-hidden="true" />
        {t('budget.personnel')}
      </h2>
      <p className="budget-card__value" title={value === null ? undefined : fmt.money(value)}>
        {value === null ? '—' : fmt.moneyCompact(value)}
      </p>
      {personnel.kind === 'error' && (
        <div className="pano-tile__state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{t('budget.personnelError')} {personnel.message}</p></div>
          <button type="button" className="button button--secondary button--sm" onClick={personnel.retry}>{t('action.retry')}</button>
        </div>
      )}
      {personnel.kind === 'none' && (
        <div className="notice notice--warning" role="status"><Icon name="alert" className="notice__icon" /><p>{t('budget.noPersonnel')}</p></div>
      )}
      {row && (
        <>
          <p className="budget-card__caption">{t('fmt.annualCost')}</p>
          {tile?.sub != null && tile.sub > 0 && <p className="budget-card__note" title={fmt.money(tile.sub)}>{t('budget.pano.rdInside', { amount: fmt.moneyCompact(tile.sub) })}</p>}
          <p className="budget-card__note">{t('budget.personnelNote')}</p>
          {row.estimated && (
            <>
              <p className="budget-card__note">
                {t('budget.estimated', { year: row.estimated.fromYear, pct: pctFmt.format(row.estimated.raisePct) })}
              </p>
              {isAdmin && <RaiseField year={year} value={row.estimated.raisePct} />}
            </>
          )}
        </>
      )}
    </section>
  );
}

/** "Artış %" (yalnız yönetici, yalnız tahmin varken): Enter/odak çıkışında doğrulanıp kaydedilir; bekleme ve hata görünür. */
function RaiseField({ year, value }: { year: number; value: number }) {
  const id = useId();
  const errId = useId();
  const writes = useBudgetWrites(year);
  const [text, setText] = useState(() => formatPercentTR(value));
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // arka plan yenilemesi odaktaki taslağı ezmez
  useEffect(() => {
    if (document.activeElement === input.current) return;
    setText(formatPercentTR(value));
    setInvalid(false);
  }, [value]);
  const commit = async () => {
    if (writes.busy) return;
    const v = parsePercentTR(text);
    if (v === null) { setInvalid(true); return; }
    setInvalid(false);
    if (v === value) { setText(formatPercentTR(value)); return; }
    const ok = await writes.setRaisePct(v);
    if (!ok) setText(formatPercentTR(value));
  };
  const error = invalid ? t('budget.raise.invalid') : writes.error;
  return (
    <span className="pct-field pano-raise">
      <label htmlFor={id} className="pct-field__label">{t('budget.raise.label')}</label>
      <span className="pct-field__box">
        <span className="pct-field__unit" aria-hidden="true">{t('scenario.raiseUnit')}</span>
        <input
          id={id}
          ref={input}
          className="pct-field__input num"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          disabled={writes.busy}
          aria-busy={writes.busy || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          title={t('budget.raise.hint')}
          onChange={(e) => { setText(e.target.value); writes.clearError(); }}
          onBlur={() => { void commit(); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); void commit(); }
            if (e.key === 'Escape') { setText(formatPercentTR(value)); setInvalid(false); writes.clearError(); }
          }}
        />
      </span>
      {writes.busy && <span className="budget-muted" role="status">{t('budget.raise.saving')}</span>}
      {error && <span id={errId} className="pct-field-error" role="alert">{error}</span>}
    </span>
  );
}
