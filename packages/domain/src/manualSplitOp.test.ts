// setManualSplit senaryo işlemi (elle dağıtım, 2026-12-22).
import { describe, expect, it } from 'vitest';
import { makeOrg } from './fixtures.ts';
import { applyOps } from './ops.ts';
import { opBodySchema, storedOpBodySchema } from './types.ts';
import type { OpBody, OrgState } from './types.ts';

const run = (body: OpBody, live: OrgState) => {
  const { state, results } = applyOps(live, [{ id: 'op1', createdAt: '2026-12-22T10:00:00Z', createdBy: 'admin1', body }]);
  return { live, state, result: results[0]! };
};
// makeOrg: h1 (MRK), h2 (dağıtıcı); h3 ve ikinci dağıtıcı h4 eklenir (hastane sırası h1, h2, h3, h4)
const org4 = (): OrgState => {
  const s = structuredClone(makeOrg());
  s.hospitals.push({ id: 'h3', code: 'C3', name: 'Üç', isDistributor: false, sortOrder: 3 }, { id: 'h4', code: 'C4', name: 'Dört', isDistributor: true, sortOrder: 4 });
  return s;
};
const h = (s: OrgState, id: string) => s.hospitals.find((x) => x.id === id)!;

describe('setManualSplit', () => {
  it('geçerli kuralı yazar, hastane sırasına dizer; canlıya dokunmaz', () => {
    const { live, state, result } = run({ kind: 'setManualSplit', hospitalId: 'h2', split: [{ hospitalId: 'h3', bp: 2500 }, { hospitalId: 'h1', bp: 7500 }] }, org4());
    expect(result.ok).toBe(true);
    expect(h(state, 'h2').manualSplit).toEqual([{ hospitalId: 'h1', bp: 7500 }, { hospitalId: 'h3', bp: 2500 }]);
    expect(h(live, 'h2').manualSplit).toBeUndefined();
  });

  it('null kuralı kaldırır (alan silinir)', () => {
    const live = org4();
    h(live, 'h2').manualSplit = [{ hospitalId: 'h1', bp: 10000 }];
    const { state, result } = run({ kind: 'setManualSplit', hospitalId: 'h2', split: null }, live);
    expect(result.ok).toBe(true);
    expect('manualSplit' in h(state, 'h2')).toBe(false);
  });

  it('bilinmeyen hastane → notFound', () => {
    expect(run({ kind: 'setManualSplit', hospitalId: 'yok', split: null }, org4()).result.error).toBe('notFound');
  });

  it('dağıtıcı olmayan hastane → invalidTarget', () => {
    expect(run({ kind: 'setManualSplit', hospitalId: 'h1', split: [{ hospitalId: 'h3', bp: 10000 }] }, org4()).result.error).toBe('invalidTarget');
  });

  it('hedef dağıtıcının kendisi, bilinmeyen ya da yinelenen → invalidTarget', () => {
    const bad = [
      [{ hospitalId: 'h2', bp: 5000 }, { hospitalId: 'h1', bp: 5000 }],
      [{ hospitalId: 'yok', bp: 5000 }, { hospitalId: 'h1', bp: 5000 }],
      [{ hospitalId: 'h1', bp: 5000 }, { hospitalId: 'h1', bp: 5000 }],
    ];
    for (const split of bad) expect(run({ kind: 'setManualSplit', hospitalId: 'h2', split }, org4()).result.error).toBe('invalidTarget');
  });

  it('Σ ≠ 10000 ya da boş liste → effortSum', () => {
    expect(run({ kind: 'setManualSplit', hospitalId: 'h2', split: [{ hospitalId: 'h1', bp: 9999 }] }, org4()).result.error).toBe('effortSum');
    expect(run({ kind: 'setManualSplit', hospitalId: 'h2', split: [] }, org4()).result.error).toBe('effortSum');
  });

  it('başka bir dağıtıcı hedef olabilir', () => {
    expect(run({ kind: 'setManualSplit', hospitalId: 'h2', split: [{ hospitalId: 'h4', bp: 10000 }] }, org4()).result.ok).toBe(true);
  });

  it('opBodySchema geçerli gövdeyi kabul eder; bp 0 ya da ondalık reddedilir', () => {
    expect(opBodySchema.safeParse({ kind: 'setManualSplit', hospitalId: 'h2', split: [{ hospitalId: 'h1', bp: 10000 }] }).success).toBe(true);
    expect(opBodySchema.safeParse({ kind: 'setManualSplit', hospitalId: 'h2', split: null }).success).toBe(true);
    expect(opBodySchema.safeParse({ kind: 'setManualSplit', hospitalId: 'h2', split: [{ hospitalId: 'h1', bp: 0 }] }).success).toBe(false);
    expect(opBodySchema.safeParse({ kind: 'setManualSplit', hospitalId: 'h2', split: [{ hospitalId: 'h1', bp: 50.5 }] }).success).toBe(false);
    expect(storedOpBodySchema.safeParse({ kind: 'setManualSplit', hospitalId: 'h2', split: null }).success).toBe(true);
  });
});
