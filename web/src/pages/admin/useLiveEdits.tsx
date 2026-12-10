// Canlı düzeltme girişlerinin ortak durumu (şema, liste, hastaneler): hangi iletişim kutusunun açık olduğu ve kutular.
// Kişi/işe giriş/departman/birim düzeltmesi yalnız yöneticide ve senaryo kapalıyken (canlı görünüm); hastane düzeltmesi
// ve ekleme senaryo açıkken de (dağıtıcı işareti gibi: senaryo işlemleri hastaneye dokunmaz, canlı ana veridir).
// Salt okunur kullanıcıda hiçbir giriş çizilmez (enabled false), kutular da hiç oluşmaz.
// Efor ve ARGE (Task 2b, Kural A): canlıda birleşik düzenleyici tek `PATCH /api/people/:id { effort, rdBp }` gönderir;
// Hastaneler satır menüsünden ve kişi düzenleme penceresinin "Efor ve ARGE'yi birlikte düzenle" düğmesinden açılır.
import type { EffortShare, Id } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { api, describeError } from '../../api.ts';
import { pickPayrollParams } from '../../chart/payrollYear.ts';
import { useToast } from '../../components/Toast.tsx';
import { EffortEditor } from '../../hospitals/EffortEditor.tsx';
import { t } from '../../i18n/tr.ts';
import { keys } from '../../scenario/data.ts';
import { CreateScenarioDialog } from '../../scenario/ScenarioBar.tsx';
import { useScenario } from '../../scenario/ScenarioContext.tsx';
import { useSession } from '../../session.tsx';
import { OrgEntityDialog, type EntityTarget } from './OrgEntityDialog.tsx';
import { HireDialog, PersonEditDialog } from './PersonEditDialog.tsx';

export type LiveTarget =
  | EntityTarget
  | { kind: 'person'; id: Id }
  /** Efor ve ARGE birlikte (canlı); rdBp: ARGE satırının açılış değeri (kişi penceresinde girilen). */
  | { kind: 'effort'; id: Id; rdBp?: number }
  /**
   * Yeni işe giriş; nodeId (nodeIds biçimi) formu o birim/departmana göre doldurur. `resume`: işe giriş kutusundan
   * açılan "Hastane ekle" kutusundan dönüş (yazılanlar korunur; eklenen hastane kadro hastanesi olarak seçilir).
   */
  | { kind: 'hire'; nodeId: string | null; resume?: { hospitalId: Id | null } };

export interface LiveEdits {
  /** Kişi, işe giriş, departman ve birim girişleri (yönetici + canlı görünüm). */
  enabled: boolean;
  /** Hastane düzelt / ekle girişleri (yönetici; senaryoda da). */
  hospitals: boolean;
  open: (target: LiveTarget) => void;
  dialogs: ReactNode;
}

export function useLiveEdits(): LiveEdits {
  const { isAdmin } = useSession();
  const { live, scenario, requestedId, paramsRows, create } = useScenario();
  const [target, setTarget] = useState<LiveTarget | null>(null);
  const [creating, setCreating] = useState(false);
  // İşe giriş kutusundan "Hastane ekle" ile çıkıldı: hastane kutusu kapanınca bu işe girişe dönülür (Z-C1).
  const [hireReturn, setHireReturn] = useState<{ nodeId: string | null } | null>(null);
  const enabled = isAdmin && Boolean(live) && !scenario && !requestedId;
  const hospitals = isAdmin && Boolean(live);
  const params = useMemo(() => (paramsRows ? pickPayrollParams(paramsRows)?.params ?? null : null), [paramsRows]);
  const qc = useQueryClient();
  const toast = useToast();

  const open = useCallback((x: LiveTarget) => {
    if (!isAdmin) return;
    setTarget(x);
  }, [isAdmin]);
  const close = useCallback(() => { setTarget(null); setHireReturn(null); }, []);
  const closeEntity = useCallback((createdId?: Id) => {
    if (hireReturn) {
      setTarget({ kind: 'hire', nodeId: hireReturn.nodeId, resume: { hospitalId: createdId ?? null } });
      setHireReturn(null);
    } else setTarget(null);
  }, [hireReturn]);

  const person = target?.kind === 'person' && live ? live.people.find((p) => p.id === target.id && p.active) ?? null : null;
  const effortPerson = target?.kind === 'effort' && live ? live.people.find((p) => p.id === target.id && p.active) ?? null : null;
  const saveEffort = useCallback(async (personId: Id, effort: EffortShare[], rdBp: number): Promise<string | null> => {
    const p = live?.people.find((x) => x.id === personId);
    try {
      await api.send('PATCH', `/api/people/${encodeURIComponent(personId)}`, { effort, rdBp });
      await qc.invalidateQueries({ queryKey: keys.org });
      if (p) toast.show(t('effort.savedLive', { name: `${p.firstName} ${p.lastName}`.trim() }), 'success');
      setTarget(null);
      return null;
    } catch (e) {
      void qc.invalidateQueries({ queryKey: keys.org });
      return describeError(e);
    }
  }, [live, qc, toast]);
  const entity = target && (target.kind === 'department' || target.kind === 'unit' || target.kind === 'hospital') ? target : null;
  const dialogs = isAdmin && live ? (
    <>
      {enabled && (
        <>
          <PersonEditDialog
            person={person}
            live={live}
            onClose={close}
            onOpenScenario={() => { setTarget(null); setCreating(true); }}
            onEditEffort={(rdBp) => { if (person) setTarget({ kind: 'effort', id: person.id, ...(rdBp === undefined ? {} : { rdBp }) }); }}
          />
          <EffortEditor
            person={effortPerson}
            hospitals={live.hospitals}
            mode="live"
            {...(target?.kind === 'effort' && target.rdBp !== undefined ? { initialRdBp: target.rdBp } : {})}
            onClose={close}
            onSave={saveEffort}
          />
          <HireDialog
            open={target?.kind === 'hire'}
            nodeId={target?.kind === 'hire' ? target.nodeId : null}
            resume={target?.kind === 'hire' ? target.resume ?? null : null}
            live={live}
            params={params}
            onClose={close}
            onOpenScenario={() => { setTarget(null); setCreating(true); }}
            onAddHospital={() => {
              setHireReturn({ nodeId: target?.kind === 'hire' ? target.nodeId : null });
              setTarget({ kind: 'hospital', id: null });
            }}
          />
          <CreateScenarioDialog open={creating} onClose={() => setCreating(false)} paramsRows={paramsRows} create={create} />
        </>
      )}
      {hospitals && <OrgEntityDialog target={entity && (enabled || entity.kind === 'hospital') ? entity : null} live={live} onClose={closeEntity} />}
    </>
  ) : null;
  return { enabled, hospitals, open, dialogs };
}
