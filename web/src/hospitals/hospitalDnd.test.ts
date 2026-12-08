import { applyOps } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { largeOrg, smallOrg } from '../chart/testFixtures.ts';
import {
  dragId, dragPersonIds, hospitalChipText, hospitalDropToOp, keyboardCopySpot, nextColumn, parseDragId, pointerCopySpot, columnAt,
  type HospitalDrag,
} from './hospitalDnd.ts';

// smallOrg: h1 = p1, p2, p3 (u1), p4, p5, p9 (u2), p7 (u3) · h2 = p6, p8 (u3, efor h1 %60 / h2 %40) · p10 ayrılmış (u1, h1)
const P = (id: string): HospitalDrag => ({ kind: 'person', id });
const U = (unitId: string, hospitalId: string): HospitalDrag => ({ kind: 'unitInHospital', unitId, hospitalId });

describe('hospitalDropToOp', () => {
  const s = smallOrg();
  it('kişi başka hastaneye → setPayrollHospital { personIds: [id] }', () => {
    expect(hospitalDropToOp(s, P('p3'), 'h2')).toEqual({ kind: 'setPayrollHospital', personIds: ['p3'], hospitalId: 'h2' });
    expect(hospitalDropToOp(s, P('p8'), 'h1')).toEqual({ kind: 'setPayrollHospital', personIds: ['p8'], hospitalId: 'h1' });
  });
  it('birim grubu → yalnız o hastanedeki o birimin (etkin) üyeleri', () => {
    // u3: p7 h1'de, p8 h2'de; h1'deki grup yalnız p7'yi taşır
    expect(hospitalDropToOp(s, U('u3', 'h1'), 'h2')).toEqual({ kind: 'setPayrollHospital', personIds: ['p7'], hospitalId: 'h2' });
    expect(hospitalDropToOp(s, U('u3', 'h2'), 'h1')).toEqual({ kind: 'setPayrollHospital', personIds: ['p8'], hospitalId: 'h1' });
    // u1: p2, p3 etkin; p10 ayrılmış (taşınmaz)
    expect(hospitalDropToOp(s, U('u1', 'h1'), 'h2')).toEqual({ kind: 'setPayrollHospital', personIds: ['p2', 'p3'], hospitalId: 'h2' });
  });
  it('aynı hastane → null', () => {
    expect(hospitalDropToOp(s, P('p3'), 'h1')).toBeNull();
    expect(hospitalDropToOp(s, P('p6'), 'h2')).toBeNull();
    expect(hospitalDropToOp(s, U('u3', 'h2'), 'h2')).toBeNull();
  });
  it('bilinmeyen/ayrılmış kişi, bilinmeyen hastane ya da o hastanede üyesi olmayan birim → null', () => {
    expect(hospitalDropToOp(s, P('yok'), 'h2')).toBeNull();
    expect(hospitalDropToOp(s, P('p10'), 'h2')).toBeNull();
    expect(hospitalDropToOp(s, P('p3'), 'h9')).toBeNull();
    expect(hospitalDropToOp(s, U('u1', 'h2'), 'h1')).toBeNull();
    expect(hospitalDropToOp(s, U('u9', 'h1'), 'h2')).toBeNull();
  });
  it('üretilen işlem applyOps ile uygulanır; elle eforlu kişide effortKept uyarısı gelir', () => {
    const body = hospitalDropToOp(s, P('p8'), 'h1')!;
    const r = applyOps(s, [{ id: 'o1', createdAt: '', createdBy: '', body }]);
    expect(r.results[0]).toEqual({ opId: 'o1', ok: true, warning: 'effortKept' });
    expect(r.state.people.find((p) => p.id === 'p8')!.payrollHospitalId).toBe('h1');
    const plain = hospitalDropToOp(s, U('u1', 'h1'), 'h2')!;
    const r2 = applyOps(s, [{ id: 'o2', createdAt: '', createdBy: '', body: plain }]);
    expect(r2.results[0]).toEqual({ opId: 'o2', ok: true });
  });
  it('büyük örgütte birim grubu yalnız o hastanenin üyelerini taşır', () => {
    const L = largeOrg();
    const unit = L.units[0]!;
    const inH1 = L.people.filter((p) => p.active && p.unitId === unit.id && p.payrollHospitalId === 'h1').map((p) => p.id);
    expect(inH1.length).toBeGreaterThan(0);
    const body = hospitalDropToOp(L, U(unit.id, 'h1'), 'h2');
    expect(body).toEqual({ kind: 'setPayrollHospital', personIds: inH1, hospitalId: 'h2' });
  });
});

describe('dragPersonIds', () => {
  it('kişi için kendisi; birim için o hastanedeki etkin üyeler', () => {
    const s = smallOrg();
    expect(dragPersonIds(s, P('p3'))).toEqual(['p3']);
    expect(dragPersonIds(s, P('p10'))).toEqual([]);
    expect(dragPersonIds(s, U('u1', 'h1'))).toEqual(['p2', 'p3']);
  });
});

describe('sürükleme kimliği', () => {
  it('kişi ve birim grubu gidiş-dönüş', () => {
    expect(dragId(P('p3'))).toBe('per:p3');
    expect(dragId(U('u3', 'h1'))).toBe('grp:h1:u3');
    expect(parseDragId('per:p3')).toEqual(P('p3'));
    expect(parseDragId('grp:h1:u3')).toEqual(U('u3', 'h1'));
    expect(parseDragId('dep:d1')).toBeNull();
    expect(parseDragId('grp:h1')).toBeNull();
  });
});

describe('hospitalChipText', () => {
  it('geçerli hedefte hastane adı, aynı hastanede "Zaten burada"', () => {
    expect(hospitalChipText(true, 'Kuzey Tıp Merkezi')).toBe('Kuzey Tıp Merkezi');
    expect(hospitalChipText(false, 'Merkez Hastanesi')).toBe('Zaten burada');
  });
});

describe('nextColumn (klavye)', () => {
  const order = ['h0', 'h1', 'h2', 'h3'];
  it('sağ/aşağı sonraki, sol/yukarı önceki; kaynak atlanır', () => {
    expect(nextColumn(order, 'h1', 'ArrowRight', 'h1')).toBe('h2');
    expect(nextColumn(order, 'h1', 'ArrowDown', 'h1')).toBe('h2');
    expect(nextColumn(order, 'h1', 'ArrowLeft', 'h1')).toBe('h0');
    expect(nextColumn(order, 'h1', 'ArrowUp', 'h1')).toBe('h0');
    expect(nextColumn(order, 'h0', 'ArrowRight', 'h1')).toBe('h2');
    expect(nextColumn(order, 'h2', 'ArrowLeft', 'h1')).toBe('h0');
  });
  it('o yönde sütun yoksa null; başka tuş null', () => {
    expect(nextColumn(order, 'h3', 'ArrowRight', 'h1')).toBeNull();
    expect(nextColumn(order, 'h0', 'ArrowLeft', 'h1')).toBeNull();
    expect(nextColumn(['h0', 'h1'], 'h0', 'ArrowLeft', 'h0')).toBeNull();
    expect(nextColumn(order, 'h1', 'Enter', 'h1')).toBeNull();
  });
});

describe('columnAt', () => {
  const cols = [
    { id: 'h0', left: 0, right: 280, top: 100, bottom: 700 },
    { id: 'h1', left: 296, right: 576, top: 100, bottom: 700 },
  ];
  it('işaretçinin altındaki sütun; aralıkta ya da dışarıda null', () => {
    expect(columnAt(cols, { x: 10, y: 300 })).toBe('h0');
    expect(columnAt(cols, { x: 400, y: 699 })).toBe('h1');
    expect(columnAt(cols, { x: 288, y: 300 })).toBeNull();
    expect(columnAt(cols, { x: 10, y: 90 })).toBeNull();
  });
});

describe('kopyanın yeri: hedef sütunun başlığını örtmez, ekranda kalır', () => {
  const bounds = { left: 88, top: 56, right: 1280, bottom: 800 };
  const copy = { w: 280, h: 64 };
  it('işaretçi modunda kopya + etiket hedef başlığın altında kalır', () => {
    // işaretçi başlığın üstünde: kopya (etiketiyle) başlığın altına iner
    const at = pointerCopySpot({ x: 400, y: 160 }, { x: 14, y: 14 }, copy, 28, { headerBottom: 240 }, bounds, 8);
    expect(at.y - 28).toBeGreaterThanOrEqual(240);
    expect(at.x).toBe(414);
  });
  it('hedef yokken işaretçinin sağ üstünde; ekrandan taşmaz', () => {
    expect(pointerCopySpot({ x: 400, y: 500 }, { x: 14, y: 14 }, copy, 28, null, bounds, 8)).toEqual({ x: 414, y: 500 - 14 - 64 });
    const edge = pointerCopySpot({ x: 1200, y: 90 }, { x: 14, y: 14 }, copy, 28, null, bounds, 8);
    expect(edge.x + copy.w).toBeLessThanOrEqual(1280 - 8);
    expect(edge.y - 28).toBeGreaterThanOrEqual(56 + 8);
  });
  it('klavyede kopya hedef sütunun içinde, başlığın hemen altında', () => {
    const at = keyboardCopySpot({ left: 296, right: 576, top: 100, bottom: 700 }, 240, copy, 28, bounds, 8);
    expect(at.x).toBe(304);
    expect(at.y - 28).toBeGreaterThanOrEqual(240);
    expect(at.y + copy.h).toBeLessThanOrEqual(700);
  });
});
