import type { OpBody, ScenarioOp } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { markDragEnd } from '../hospitals/dragDom.ts';
import { afterDragGuard, costZeroEdit, costZeroPending } from './costZero.ts';

let n = 0;
const op = (body: OpBody, id = `o${++n}`): ScenarioOp => ({ id, createdAt: '2026-12-10T10:00:00Z', createdBy: 'a1', body });
const on = (personId: string, id?: string) => op({ kind: 'setCostZero', personId, on: true }, id);
const off = (personId: string, id?: string) => op({ kind: 'setCostZero', personId, on: false }, id);

describe('costZeroEdit: onay kutusu -> senaryo işlemi', () => {
  it('işaretle (bayraksız kişi): setCostZero on:true ekler', () => {
    expect(costZeroEdit([], 'p1', false, true)).toEqual({ kind: 'add', body: { kind: 'setCostZero', personId: 'p1', on: true } });
  });

  it('zaten işaretli kişiyi işaretlemek ve hiç sıfırlanmamış kişide işareti kaldırmak işlem üretmez (no-op yok)', () => {
    expect(costZeroEdit([on('p1')], 'p1', true, true)).toBeNull();
    expect(costZeroEdit([], 'p1', false, false)).toBeNull();
    // "geri alındı" kaydı yalnız gerçekten sıfırlanmış kişi için olur
    expect(costZeroEdit([on('p2')], 'p1', false, false)).toBeNull();
  });

  it('aynı senaryoda işaretlenmiş kişinin işaretini kaldırmak o işlemi siler (değişiklik listesi temiz kalır)', () => {
    expect(costZeroEdit([on('p1', 'a'), on('p2', 'b')], 'p1', true, false)).toEqual({ kind: 'remove', opId: 'a' });
  });

  it('birden çok setCostZero ya da başka işlem karışıksa on:false ekler (geçmiş bozulmaz)', () => {
    const ops = [on('p1', 'a'), off('p1', 'b'), on('p1', 'c')];
    expect(costZeroEdit(ops, 'p1', true, false)).toEqual({ kind: 'add', body: { kind: 'setCostZero', personId: 'p1', on: false } });
    const dup = [on('p1', 'a'), on('p1', 'b')];
    expect(costZeroEdit(dup, 'p1', true, false)).toEqual({ kind: 'add', body: { kind: 'setCostZero', personId: 'p1', on: false } });
  });

  it('başka işlemler (kadro, efor) silme kararını etkilemez', () => {
    const ops = [op({ kind: 'setPayrollHospital', personIds: ['p1'], hospitalId: 'h2' }), on('p1', 'a'), op({ kind: 'setEffort', personId: 'p1', effort: [{ hospitalId: 'h2', bp: 10000 }] })];
    expect(costZeroEdit(ops, 'p1', true, false)).toEqual({ kind: 'remove', opId: 'a' });
  });
});

describe('costZeroPending: bekleyen setCostZero işlemi olan kişiler (kutu kilitlenir)', () => {
  it('yalnız bekleyen (geçici ekleme ya da silinen) setCostZero işlemlerinin kişileri', () => {
    const ops = [on('p1', 't1'), on('p2', 's2'), op({ kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 10000 }] }, 'e3')];
    expect([...costZeroPending(ops, new Set(['t1', 'e3']))]).toEqual(['p1']);
    expect(costZeroPending(ops, new Set()).size).toBe(0);
  });
});

describe('afterDragGuard: sürüklemenin ardından gelen tıklama kutuyu değiştirmez', () => {
  it('sürükleme az önce bittiyse çağrı yutulur, değilse geçer', async () => {
    await new Promise((r) => setTimeout(r, 320)); // modül yüklenmesinden beri 300 ms geçsin
    const calls: boolean[] = [];
    const guarded = afterDragGuard((v: boolean) => { calls.push(v); });
    guarded(true);
    markDragEnd();
    guarded(false);
    expect(calls).toEqual([true]);
    await new Promise((r) => setTimeout(r, 320));
    guarded(false);
    expect(calls).toEqual([true, false]);
  });
});
