// Elle dağıtım (2026-12-22): Excel içe aktarma kuralı korur; kapsamlı kullanıcı kural işlemini görür.
import { describe, expect, it } from 'vitest';
import type { OrgState, ScenarioOp } from '@os/domain';
import { mergeImport } from './excel/validate.ts';
import { scopeScenario } from './scope.ts';

const live = (): OrgState => ({
  version: 1,
  rootName: 'Genel Müdürlük',
  hospitals: [
    { id: 'h-gm', code: 'GM', name: 'Genel Müdürlük', isDistributor: true, sortOrder: 0, manualSplit: [{ hospitalId: 'h-mrk', bp: 10000 }] },
    { id: 'h-mrk', code: 'MRK', name: 'Merkez', isDistributor: false, sortOrder: 1 },
  ],
  departments: [{ id: 'd1', name: 'BT', description: '', accent: '', headPersonId: null }, { id: 'd2', name: 'IK', description: '', accent: '', headPersonId: null }],
  units: [],
  people: [],
});

describe('elle dağıtım: sunucu yardımcıları', () => {
  it('Excel içe aktarma (hastane satırı güncellense de) kuralı korur', () => {
    const r = mergeImport(live(), {
      hospitals: [{ row: 2, code: 'GM', name: 'Genel Müdürlük Yeni', isDistributor: true, sortOrder: 0 }],
      departments: [], units: [], people: [], efforts: [],
    } as unknown as Parameters<typeof mergeImport>[1]);
    expect(r.state.hospitals.find((h) => h.code === 'GM')!.manualSplit).toEqual([{ hospitalId: 'h-mrk', bp: 10000 }]);
  });

  it('kapsamlı kullanıcı setManualSplit işlemini görür (rakamlarını etkiler)', () => {
    const op: ScenarioOp = { id: 'o1', createdAt: '2026-12-22T10:00:00Z', createdBy: 'a', body: { kind: 'setManualSplit', hospitalId: 'h-gm', split: null } };
    const r = scopeScenario(live(), [op], false, { all: false, departmentIds: ['d2'] });
    expect(r.ops.map((o) => o.id)).toEqual(['o1']);
    expect(r.scoped.state.hospitals.find((h) => h.id === 'h-gm')!.manualSplit).toBeUndefined();
  });
});
