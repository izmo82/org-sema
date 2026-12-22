// /butce: bütçe yönetimi iskeleti (Task 8). Başlık satırında yıl ve hastane seçici, altında altı sekme. Sekme, hastane
// seçimi, süzgeç ve açık kalem URL'dedir (budget/urlState.ts; tutar yok); yıl ekran durumudur (varsayılan 2027).
// Personel satırı canlı kadrodan istemcide hesaplanır; senaryolar bütçeye yansımaz. Pano budget/Dashboard.tsx; sürüm yoksa
// Pano yalnız Personel kutusu ve "Bu yıl için bütçe yüklenmedi." boş durumunu gösterir. Dağıtım ve Tasarruf sekmeleri budget/AllocationTab.tsx ve SavingsTab.tsx; Yükleme ve sürümler sekmesi budget/ImportTab.tsx (sürüm yokken de açılır: ilk yükleme buradan; user yalnız sürümleri görür).
import type { BudgetItem, Hospital, Id } from '@os/domain';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { describeError } from '../api.ts';
import { Empty, Select, Skeleton } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { useBudget, useBudgetYears, type BudgetResponse } from '../budget/data.ts';
import { AllocationTab } from '../budget/AllocationTab.tsx';
import { Dashboard, type PersonnelState } from '../budget/Dashboard.tsx';
import { emptyFilter, type BudgetFilter } from '../budget/filterModel.ts';
import { HospitalPicker } from '../budget/HospitalPicker.tsx';
import { ImportTab } from '../budget/ImportTab.tsx';
import { ItemsTab } from '../budget/ItemsTab.tsx';
import { personnelRow } from '../budget/personnel.ts';
import { SavingsTab } from '../budget/SavingsTab.tsx';
import { budgetPanelId, budgetTabId, TabBar } from '../budget/TabBar.tsx';
import { budgetUrl, parseBudgetUrl, stableIds, type BudgetTab, type BudgetUrlState } from '../budget/urlState.ts';
import { DEFAULT_BUDGET_YEAR } from '../budget/years.ts';
import { t } from '../i18n/tr.ts';
import { liveSide, useLiveOrg, usePayrollParams } from '../scenario/data.ts';
import { hasActiveManualSplit } from '../allocation/manualSplit.ts';
import { ManualSplitBadge } from '../allocation/ManualSplitBadge.tsx';

export function BudgetPage() {
  const [params, setParams] = useSearchParams();
  const urlKey = params.toString();
  const state = useMemo(() => parseBudgetUrl(urlKey), [urlKey]);
  const navigate = useNavigate();
  const [year, setYear] = useState(DEFAULT_BUDGET_YEAR);
  // "Mevcut / Tasarruflu" anahtarı: ekran durumu (tutar taşımaz); sekmeler arası dönüşte korunur
  const [savingsOn, setSavingsOn] = useState(false);
  const years = useBudgetYears(year);
  const org = useLiveOrg();
  const paramsRows = usePayrollParams();
  const budget = useBudget(year);

  /** Durumu URL'ye yazar. Sekme geçişi geçmişe eklenir (geri düğmesi önceki sekmeye döner); seçim değişimi eklemez. */
  const update = useCallback((patch: Partial<BudgetUrlState>, replace: boolean) => {
    setParams(new URLSearchParams(budgetUrl({ ...state, ...patch })), { replace });
  }, [state, setParams]);

  const raisePct = budget.data?.settings.raisePct ?? 0;
  // Yükleme hatası "parametre yok"tan ayrıdır: hata ve yeniden dene gösterilir, noPersonnel yalnız veri yüklenip parametre yokken
  const personnel = useMemo<PersonnelState>(() => {
    if (org.error || paramsRows.error) {
      return {
        kind: 'error',
        message: describeError(org.error ?? paramsRows.error),
        retry: () => {
          if (org.error) void org.refetch();
          if (paramsRows.error) void paramsRows.refetch();
        },
      };
    }
    const row = org.data && paramsRows.data ? personnelRow(org.data, paramsRows.data, year, raisePct) : null;
    return row ? { kind: 'ok', row } : { kind: 'none' };
  }, [org, paramsRows, year, raisePct]);
  const hospitals = useMemo(() => org.data?.hospitals ?? [], [org.data]);
  // Elle dağıtım etiketi (canlı durum; 2026-12-22): kuralı olan dağıtıcı varsa başlıkta, tıklayınca salt okunur ayrıntı
  const liveForBadge = useMemo(() => (org.data && hasActiveManualSplit(org.data) ? liveSide(org.data, paramsRows.data) : null), [org.data, paramsRows.data]);
  // Kararlı dizi: her çizimde yeni dizi olursa liste satırları (ItemsTab) her tuş vuruşunda yeniden hesaplanır
  // Arama her tuşta URL'yi yazar ve parseBudgetUrl yeni dizi üretir: içerik aynıysa başvuru sabit tutulur (stableIds)
  const idsRef = useRef<readonly string[]>([]);
  idsRef.current = stableIds(idsRef.current, state.hospitalIds);
  const stableHospitalIds = idsRef.current;
  const chosen = useMemo(() => {
    const known = new Set(hospitals.map((h) => h.id));
    return stableHospitalIds.filter((id) => known.has(id));
  }, [hospitals, stableHospitalIds]);
  const hasVersion = budget.data !== undefined && (budget.data.versions.opex !== null || budget.data.versions.capex !== null);

  return (
    <div className="page page--budget">
      <header className="budget-head">
        <h1 className="page-title">{t('nav.butce')}</h1>
        <ManualSplitBadge side={liveForBadge} />
        <div className="budget-head__controls">
          <label className="budget-field">
            <span className="budget-field__label">{t('budget.year')}</span>
            <Select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
          </label>
          {org.data && (
            <HospitalPicker hospitals={hospitals} selected={chosen} onChange={(ids) => update({ hospitalIds: ids }, true)} />
          )}
        </div>
      </header>

      <TabBar tab={state.tab} onChange={(tab) => update({ tab, itemId: null }, false)} />

      <div id={budgetPanelId} role="tabpanel" aria-labelledby={budgetTabId(state.tab)} className="budget-panel" tabIndex={-1}>
        {budget.error ? (
          <div className="chart-page__state">
            <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(budget.error)}</p></div>
            <button type="button" className="button button--secondary" onClick={() => { void budget.refetch(); }}>{t('action.retry')}</button>
          </div>
        ) : budget.isPending || (org.isPending && !paramsRows.error) || (paramsRows.isPending && !org.error) ? (
          <Skeleton rows={4} />
        ) : (
          <TabContent
            tab={state.tab}
            hasVersion={hasVersion}
            kindVersions={budget.data.versions}
            personnel={personnel}
            hospitalIds={chosen}
            year={year}
            savingsOn={savingsOn}
            onSavingsOn={setSavingsOn}
            onNavigate={(search) => navigate({ search })}
            list={{
              year,
              items: budget.data.items,
              hospitals,
              filter: state.filter,
              itemId: state.itemId,
              // süzgeç ve açık kalem geçmişe eklenmez (geri düğmesi önceki sekmeye döner); dağıtıma geçiş eklenir
              onFilter: (filter) => update({ filter }, true),
              onOpen: (itemId) => update({ itemId }, true),
              onAllocate: (itemId) => update({ tab: 'dagitim', itemId, filter: emptyFilter() }, false),
              // Tasarruf satırı: kalemin tür sekmesinde Task 9 paneli (hedef orada girilir); sekme geçişi geçmişe eklenir
              onOpenOnKindTab: (item) => update({ tab: item.kind, itemId: item.id, filter: emptyFilter() }, false),
            }}
          />
        )}
      </div>
    </div>
  );
}

/** OPEX/CAPEX sekmesinin ihtiyaç duyduğu veri ve yazıcılar (URL durumu BudgetPage'de). */
interface ListProps {
  year: number;
  items: BudgetItem[];
  hospitals: readonly Pick<Hospital, 'id' | 'name'>[];
  filter: BudgetFilter;
  itemId: Id | null;
  onFilter: (f: BudgetFilter) => void;
  onOpen: (id: Id | null) => void;
  onAllocate: (id: Id) => void;
  onOpenOnKindTab: (item: BudgetItem) => void;
}

function TabContent({ tab, hasVersion, kindVersions, personnel, hospitalIds, year, savingsOn, onSavingsOn, onNavigate, list }: {
  tab: BudgetTab;
  hasVersion: boolean;
  kindVersions: BudgetResponse['versions'];
  personnel: PersonnelState;
  hospitalIds: readonly string[];
  year: number;
  savingsOn: boolean;
  onSavingsOn: (on: boolean) => void;
  onNavigate: (search: string) => void;
  list: ListProps;
}) {
  // OPEX ve CAPEX kendi sürümüne bakar; diğer sekmeler iki türden biri varsa dolu sayılır
  const loaded = tab === 'opex' ? kindVersions.opex !== null : tab === 'capex' ? kindVersions.capex !== null : hasVersion;
  if (tab === 'pano') {
    return (
      <Dashboard
        year={year}
        items={list.items}
        hospitals={list.hospitals}
        hospitalIds={hospitalIds}
        personnel={personnel}
        hasVersion={hasVersion}
        savingsOn={savingsOn}
        onSavingsOn={onSavingsOn}
        onNavigate={onNavigate}
      />
    );
  }
  if (tab === 'opex' || tab === 'capex') {
    // tür değişince seçim ve sıralama sıfırlanır (key)
    const { onOpenOnKindTab: _o, ...itemsProps } = list;
    return loaded ? <ItemsTab key={tab} kind={tab} hospitalIds={hospitalIds} {...itemsProps} /> : <Empty title={t('budget.empty')} />;
  }
  // yükleme sekmesi sürüm yokken de çalışır (ilk yükleme); yıl değişince önizleme iptal edilsin diye yıla bağlı key
  if (tab === 'yukleme') return <ImportTab key={year} year={year} items={list.items} hospitals={list.hospitals} versions={kindVersions} />;
  if (!loaded) return <Empty title={t('budget.empty')} />;
  if (tab === 'dagitim') {
    return (
      <AllocationTab
        year={year}
        items={list.items}
        hospitals={list.hospitals}
        hospitalIds={hospitalIds}
        itemId={list.itemId}
        onOpen={list.onOpen}
      />
    );
  }
  if (tab === 'tasarruf') {
    return (
      <SavingsTab
        year={year}
        items={list.items}
        hospitals={list.hospitals}
        hospitalIds={hospitalIds}
        onOpenItem={list.onOpenOnKindTab}
      />
    );
  }
  return null;
}
