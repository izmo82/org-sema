import { describe, expect, it } from 'vitest';
import { keepDecision, matchKey, normName, planReimport } from './match.ts';
import type { Existing, Incoming } from './match.ts';

const base = { kind: 'opex' as const, hospitalId: 'h1', subLabel: '', sheetGroup: 'Grup', costCenter: 'CC1', name: 'Lisans' };

function ex(id: string, over: Partial<Existing> = {}): Existing {
  return { id, key: 'k', annual: 1_000_00, signature: 's', descriptor: 'd', amountSource: 'computed', hasEdits: false, ...over };
}
function inc(tempId: string, over: Partial<Incoming> = {}): Incoming {
  return { tempId, key: 'k', annual: 1_000_00, signature: 's', descriptor: 'd', ...over };
}

describe('normName / matchKey', () => {
  it('Türkçe harfleri, büyük/küçük harfi ve boşluğu katlar', () => {
    expect(normName('  IŞIK   İlker Çağlar Üğür Ö ')).toBe('isik ilker caglar ugur o');
    expect(normName('Âlî Îçin Ûst')).toBe('ali icin ust');
  });
  it('matchKey: ad büyük/küçük ve Türkçe harf farkı anahtarı değiştirmez', () => {
    expect(matchKey(base)).toBe(matchKey({ ...base, name: '  LİSANS ', sheetGroup: 'GRUP' }));
    expect(matchKey(base)).not.toBe(matchKey({ ...base, hospitalId: 'h2' }));
    expect(matchKey(base)).not.toBe(matchKey({ ...base, kind: 'capex' }));
    expect(matchKey({ ...base, hospitalId: null })).not.toBe(matchKey(base));
  });
});

describe('planReimport', () => {
  it('aynı anahtar tek aday eşleşir; ad büyük/küçük ve Türkçe harf farkı eşleşmeye engel değil', () => {
    const k1 = matchKey(base);
    const k2 = matchKey({ ...base, name: 'LİSANS' });
    const p = planReimport([ex('e1', { key: k1 })], [inc('t1', { key: k2 })], {}, {});
    expect(p.unchanged).toEqual([{ tempId: 't1', id: 'e1' }]);
    expect(p.added).toEqual([]);
    expect(p.removed).toEqual([]);
    expect(p.ambiguous).toEqual([]);
  });

  it('aynı anahtarlı iki aday: tutarı belirgin yakın olan eşleşir, yakın ikisi belirsiz', () => {
    const clear = planReimport(
      [ex('e1', { annual: 100_000 }), ex('e2', { annual: 500_000 })],
      [inc('t1', { annual: 110_000 })],
      {}, {},
    );
    expect(clear.changed).toEqual([{ tempId: 't1', id: 'e1', signatureChanged: false }]);
    expect(clear.removed).toEqual([{ id: 'e2', hasEdits: false }]);
    expect(clear.ambiguous).toEqual([]);

    const close = planReimport(
      [ex('e1', { annual: 100_000 }), ex('e2', { annual: 104_000 })],
      [inc('t1', { annual: 102_000 })],
      {}, {},
    );
    expect(close.ambiguous).toEqual([{ tempId: 't1', candidates: ['e1', 'e2'] }]);
    expect(close.added).toEqual([]);
    expect(close.changed).toEqual([]);
    expect(close.unchanged).toEqual([]);
  });

  it('eşik: en yakın ikinci en yakından tam %10 yakınsa otomatik, değilse soru', () => {
    // d1=90, d2=100 -> 900 <= 900 otomatik
    const edge = planReimport(
      [ex('e1', { annual: 1_000 }), ex('e2', { annual: 1_190 })],
      [inc('t1', { annual: 1_090 })],
      {}, {},
    );
    expect(edge.ambiguous).toEqual([]);
    expect(edge.changed[0]?.id).toBe('e1');
    // d1=91, d2=99 -> 910 > 891 soru
    const over = planReimport(
      [ex('e1', { annual: 1_000 }), ex('e2', { annual: 1_190 })],
      [inc('t1', { annual: 1_091 })],
      {}, {},
    );
    expect(over.ambiguous).toHaveLength(1);
  });

  it('eşit uzaklıkta (sıfır dahil) ikiz olmayan adaylar otomatik eşleşmez', () => {
    // Task 13c: birebir ikizler (imza + açıklayıcı alan da eşit) artık sırayla eşleşir; bu test ikiz olmayanı sınar.
    const p = planReimport(
      [ex('e1', { annual: 500, descriptor: 'd1' }), ex('e2', { annual: 500, descriptor: 'd2' })],
      [inc('t1', { annual: 500, descriptor: 'd3' })],
      {}, {},
    );
    expect(p.ambiguous).toEqual([{ tempId: 't1', candidates: ['e1', 'e2'] }]);
  });

  describe('birebir ikizler (Task 13c)', () => {
    it('iki mevcut ikiz + iki gelen ikiz: soru yok, kaynak sırasıyla 1.↔1., 2.↔2.', () => {
      const p = planReimport([ex('e1'), ex('e2')], [inc('t1'), inc('t2')], {}, {});
      expect(p.ambiguous).toEqual([]);
      expect(p.unchanged).toEqual([{ tempId: 't1', id: 'e1' }, { tempId: 't2', id: 'e2' }]);
      expect(p.changed).toEqual([]);
      expect(p.added).toEqual([]);
      expect(p.removed).toEqual([]);
    });

    it('üç ikizden ikisi gelirse 2 eşleşme (ilk ikisi) + 1 kaldırılan', () => {
      const p = planReimport([ex('e1'), ex('e2'), ex('e3')], [inc('t1'), inc('t2')], {}, {});
      expect(p.ambiguous).toEqual([]);
      expect(p.unchanged).toEqual([{ tempId: 't1', id: 'e1' }, { tempId: 't2', id: 'e2' }]);
      expect(p.removed).toEqual([{ id: 'e3', hasEdits: false }]);
    });

    it('ikizlerden yalnız biri düzenliyken sıra korunur: düzenli olan düzenli kalemle eşleşir', () => {
      const p = planReimport([ex('e1'), ex('e2', { hasEdits: true })], [inc('t1'), inc('t2')], {}, {});
      expect(p.ambiguous).toEqual([]);
      expect(p.unchanged).toEqual([{ tempId: 't1', id: 'e1' }, { tempId: 't2', id: 'e2' }]);
      expect(p.removed).toEqual([]);
    });

    it('ikiz mevcut + farklı tutarlı üçüncü aday: gelen ikize ilk boş ikizle eşleşir', () => {
      const p = planReimport(
        [ex('e0', { annual: 900_000 }), ex('e1'), ex('e2')],
        [inc('t1'), inc('t2')],
        {}, {},
      );
      expect(p.ambiguous).toEqual([]);
      expect(p.unchanged).toEqual([{ tempId: 't1', id: 'e1' }, { tempId: 't2', id: 'e2' }]);
      expect(p.removed).toEqual([{ id: 'e0', hasEdits: false }]);
    });

    it('kur değişince: eski kurdaki yıllık ile gelen yıllık farklı olsa da ikizler sırayla eşleşir (F4)', () => {
      const p = planReimport(
        [ex('e1', { annual: 1_000 }), ex('e2', { annual: 1_000 })],
        [inc('t1', { annual: 1_300 }), inc('t2', { annual: 1_300 })],
        {}, {},
      );
      expect(p.ambiguous).toEqual([]);
      expect(p.changed.map((c) => [c.tempId, c.id])).toEqual([['t1', 'e1'], ['t2', 'e2']]);
      expect(p.added).toEqual([]);
      expect(p.removed).toEqual([]);
    });

    it('ikiz olmayan eşit uzaklıklı adaylar (farklı imza ya da açıklayıcı alan) hâlâ belirsiz', () => {
      const sig = planReimport([ex('e1', { signature: 'a' }), ex('e2', { signature: 'b' })], [inc('t1', { signature: 'c' })], {}, {});
      expect(sig.ambiguous).toEqual([{ tempId: 't1', candidates: ['e1', 'e2'] }]);
      const desc = planReimport([ex('e1', { descriptor: 'a' }), ex('e2', { descriptor: 'b' })], [inc('t1', { descriptor: 'c' })], {}, {});
      expect(desc.ambiguous).toEqual([{ tempId: 't1', candidates: ['e1', 'e2'] }]);
    });
  });

  it('aday sonraki bir gelene kesin daha yakınsa bu gelen belirsiz kalır', () => {
    // t1 e1'e 40 uzak (e2'ye 400); ama t2 e1'e 10 uzak -> t1 belirsiz.
    const p = planReimport(
      [ex('e1', { annual: 1_000 }), ex('e2', { annual: 1_440 })],
      [inc('t1', { annual: 1_040 }), inc('t2', { annual: 1_010 })],
      {}, {},
    );
    expect(p.ambiguous.map((a) => a.tempId)).toEqual(['t1']);
    expect(p.changed).toEqual([{ tempId: 't2', id: 'e1', signatureChanged: false }]);
  });

  it('gelen için aday kalmadıysa eklenmiş sayılır; hiç eşleşmeyen mevcut kaldırılmış', () => {
    const p = planReimport(
      [ex('e1', { key: 'a' })],
      [inc('t1', { key: 'a' }), inc('t2', { key: 'a' }), inc('t3', { key: 'b' })],
      {}, {},
    );
    expect(p.unchanged).toEqual([{ tempId: 't1', id: 'e1' }]);
    expect(p.added).toEqual(['t2', 't3']);
    const r = planReimport([ex('e9', { key: 'z' })], [], {}, {});
    expect(r.removed).toEqual([{ id: 'e9', hasEdits: false }]);
  });

  it('elle eşleme kaldırılanı yeniyle bağlar, kimlik korunur', () => {
    const p = planReimport(
      [ex('e1', { key: 'eski', annual: 100_000 })],
      [inc('t1', { key: 'yeni', annual: 120_000 })],
      { t1: 'e1' }, {},
    );
    expect(p.changed).toEqual([{ tempId: 't1', id: 'e1', signatureChanged: false }]);
    expect(p.added).toEqual([]);
    expect(p.removed).toEqual([]);
  });

  it('kaldırılan düzenlemeli kalem hasEdits ile işaretli', () => {
    const p = planReimport([ex('e1', { key: 'x', hasEdits: true }), ex('e2', { key: 'y' })], [], {}, {});
    expect(p.removed).toEqual([{ id: 'e1', hasEdits: true }, { id: 'e2', hasEdits: false }]);
  });

  it('yalnız açıklayıcı alan farkı: changed, signatureChanged false; imza farkı true', () => {
    const d = planReimport([ex('e1')], [inc('t1', { descriptor: 'd2' })], {}, {});
    expect(d.changed).toEqual([{ tempId: 't1', id: 'e1', signatureChanged: false }]);
    expect(d.unchanged).toEqual([]);
    const s = planReimport([ex('e1')], [inc('t1', { signature: 's2' })], {}, {});
    expect(s.changed).toEqual([{ tempId: 't1', id: 'e1', signatureChanged: true }]);
    const a = planReimport([ex('e1')], [inc('t1', { annual: 5 })], {}, {});
    expect(a.changed).toEqual([{ tempId: 't1', id: 'e1', signatureChanged: false }]);
  });

  it('öncelik: elle eşleme > belirsiz cevabı > otomatik', () => {
    const existing = [ex('e1', { annual: 100 }), ex('e2', { annual: 100 })];
    // Cevap e2 diyor, elle eşleme e1 diyor: elle kazanır.
    const both = planReimport(existing, [inc('t1', { annual: 100 })], { t1: 'e1' }, { t1: 'e2' });
    expect(both.unchanged).toEqual([{ tempId: 't1', id: 'e1' }]);
    // Cevap tek başına belirsizi çözer.
    const ans = planReimport(existing, [inc('t1', { annual: 100 })], {}, { t1: 'e2' });
    expect(ans.unchanged).toEqual([{ tempId: 't1', id: 'e2' }]);
    expect(ans.removed).toEqual([{ id: 'e1', hasEdits: false }]);
    // Elle eşlenen mevcut, otomatik eşleşmeye kapalı.
    const taken = planReimport([ex('e1')], [inc('t1', { key: 'baska' }), inc('t2')], { t1: 'e1' }, {});
    expect(taken.unchanged).toEqual([{ tempId: 't1', id: 'e1' }]);
    expect(taken.added).toEqual(['t2']);
  });

  it("belirsiz cevabı 'new' geleni eklenmiş yapar ve mevcudu tüketmez", () => {
    const p = planReimport([ex('e1')], [inc('t1')], {}, { t1: 'new' });
    expect(p.added).toEqual(['t1']);
    expect(p.removed).toEqual([{ id: 'e1', hasEdits: false }]);
  });

  it('geçersiz elle eşleme / cevap yok sayılır, atmaz', () => {
    // bilinmeyen kimlik: otomatik eşleşmeye düşer
    const unknown = planReimport([ex('e1')], [inc('t1')], { t1: 'yok' }, { t1: 'yok2' });
    expect(unknown.unchanged).toEqual([{ tempId: 't1', id: 'e1' }]);
    // aynı mevcut iki gelene elle verildi: ikincisi yok sayılır
    const dup = planReimport([ex('e1', { key: 'a' })], [inc('t1', { key: 'b' }), inc('t2', { key: 'c' })], { t1: 'e1', t2: 'e1' }, {});
    expect(dup.unchanged).toEqual([{ tempId: 't1', id: 'e1' }]);
    expect(dup.added).toEqual(['t2']);
    // bilinmeyen tempId yok sayılır
    expect(() => planReimport([ex('e1')], [inc('t1')], { zzz: 'e1' }, { qqq: 'new' })).not.toThrow();
    // cevap, elle eşlemeyle alınmış kimliği gösteriyor
    const taken = planReimport(
      [ex('e1', { key: 'a' }), ex('e2', { key: 'b' })],
      [inc('t1', { key: 'a' }), inc('t2', { key: 'a' })],
      { t1: 'e1' }, { t2: 'e1' },
    );
    expect(taken.unchanged).toEqual([{ tempId: 't1', id: 'e1' }]);
    expect(taken.added).toEqual(['t2']);
  });

  it('bir mevcut kalem en çok bir gelenle eşleşir', () => {
    const p = planReimport([ex('e1')], [inc('t1'), inc('t2')], {}, {});
    const ids = [...p.changed, ...p.unchanged].map((x) => x.id);
    expect(ids).toEqual(['e1']);
  });
});

describe('keepDecision', () => {
  it('excel dışı ve imza aynı ise korunur', () => {
    expect(keepDecision('excel', false)).toBe(true);
    expect(keepDecision('excel', true)).toBe(false);
    expect(keepDecision('computed', false)).toBe(false);
    expect(keepDecision('manual', false)).toBe(true);
    expect(keepDecision('excluded', false)).toBe(true);
    expect(keepDecision('excluded', true)).toBe(false);
  });
});
