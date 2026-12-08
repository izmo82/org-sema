// Canlı düzeltme girişlerinin ortak durumu (şema, liste, hastaneler): hangi iletişim kutusunun açık olduğu ve kutular.
// Kişi/işe giriş/departman/birim düzeltmesi yalnız yöneticide ve senaryo kapalıyken (canlı görünüm); hastane düzeltmesi
// ve ekleme senaryo açıkken de (dağıtıcı işareti gibi: senaryo işlemleri hastaneye dokunmaz, canlı ana veridir).
// Salt okunur kullanıcıda hiçbir giriş çizilmez (enabled false), kutular da hiç oluşmaz.
import type { Id } from '@os/domain';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { pickPayrollParams } from '../../chart/payrollYear.ts';
import { CreateScenarioDialog } from '../../scenario/ScenarioBar.tsx';
import { useScenario } from '../../scenario/ScenarioContext.tsx';
import { useSession } from '../../session.tsx';
import { OrgEntityDialog, type EntityTarget } from './OrgEntityDialog.tsx';
import { HireDialog, PersonEditDialog } from './PersonEditDialog.tsx';

export type LiveTarget =
  | EntityTarget
  | { kind: 'person'; id: Id }
  /** Yeni işe giriş; nodeId (nodeIds biçimi) formu o birim/departmana göre doldurur. */
  | { kind: 'hire'; nodeId: string | null };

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
  const enabled = isAdmin && Boolean(live) && !scenario && !requestedId;
  const hospitals = isAdmin && Boolean(live);
  const params = useMemo(() => (paramsRows ? pickPayrollParams(paramsRows)?.params ?? null : null), [paramsRows]);

  const open = useCallback((x: LiveTarget) => {
    if (!isAdmin) return;
    setTarget(x);
  }, [isAdmin]);
  const close = useCallback(() => setTarget(null), []);

  const person = target?.kind === 'person' && live ? live.people.find((p) => p.id === target.id && p.active) ?? null : null;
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
          />
          <HireDialog
            open={target?.kind === 'hire'}
            nodeId={target?.kind === 'hire' ? target.nodeId : null}
            live={live}
            params={params}
            onClose={close}
            onOpenScenario={() => { setTarget(null); setCreating(true); }}
            onAddHospital={() => setTarget({ kind: 'hospital', id: null })}
          />
          <CreateScenarioDialog open={creating} onClose={() => setCreating(false)} paramsRows={paramsRows} create={create} />
        </>
      )}
      {hospitals && <OrgEntityDialog target={entity && (enabled || entity.kind === 'hospital') ? entity : null} live={live} onClose={close} />}
    </>
  ) : null;
  return { enabled, hospitals, open, dialogs };
}
