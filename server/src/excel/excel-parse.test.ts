// Excel ayrıştırma ve içe aktarma doğrulaması (veritabanısız). Dosyalar testte exceljs ile üretilir.
import { deflateRawSync } from 'node:zlib';
import type { OrgState } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { buildBook, personRow, readBook, sheetRows, type Cell } from '../../../tests/helpers/xlsx.ts';
import { safeCell } from './export.ts';
import { parseWorkbook, toBool, toIsoDate, toKurus, toPayType, toRdBp } from './parse.ts';
import { buildTemplate } from './template.ts';
import { mergeImport, sortErrors } from './validate.ts';
import { assertSafeXlsx } from './zip.ts';

const EMPTY: OrgState = { version: 1, rootName: 'Genel Müdürlük', hospitals: [], departments: [], units: [], people: [] };

let seq = 0;
const ids = () => `id-${++seq}`;

const BASE = {
  Hastaneler: [['GM', 'Genel Müdürlük', 'Evet', 0], ['MRK', 'Merkez Hastanesi', 'Hayır', 1]],
  Departmanlar: [['Bilgi Teknolojileri', 'BT işleri', null]],
  Birimler: [['Bilgi Teknolojileri', 'Altyapı', 'Sunucular', null]],
};

async function parseAndMerge(spec: Parameters<typeof buildBook>[0], live: OrgState = EMPTY) {
  const { org, errors } = await parseWorkbook(await buildBook(spec));
  const m = mergeImport(live, org, ids);
  return { org, parseErrors: errors, ...m, errors: [...errors, ...m.errors] };
}

describe('Türkçe biçimli hücreler', () => {
  it('tarih: "01.03.2019" metni, gerçek Excel tarih hücresi ve "2019-03-01" aynı sonucu verir', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...BASE,
      Personel: [
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '01.03.2019' }),
        personRow({ no: 'S2', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: new Date(Date.UTC(2019, 2, 1)) }),
        personRow({ no: 'S3', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '2019-03-01' }),
      ],
    }));
    expect(errors).toEqual([]);
    expect(org.people.map((p) => p.startDate)).toEqual(['2019-03-01', '2019-03-01', '2019-03-01']);
  });

  it('tutar: "12.500,00", "12500" ve sayı hücresi 12500 → 1_250_000 kuruş', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...BASE,
      Personel: [
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM', amount: '12.500,00' }),
        personRow({ no: 'S2', dept: 'Bilgi Teknolojileri', hospital: 'GM', amount: '12500' }),
        personRow({ no: 'S3', dept: 'Bilgi Teknolojileri', hospital: 'GM', amount: 12500 }),
      ],
    }));
    expect(errors).toEqual([]);
    expect(org.people.map((p) => p.payAmount)).toEqual([1_250_000, 1_250_000, 1_250_000]);
  });

  it('"Şükrü Çağlar" olduğu gibi; " Evet " → true; ücret tipi etiketleri', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...BASE,
      Personel: [
        personRow({ no: 'S1', first: 'Şükrü Çağlar', last: 'Işıkoğlu', dept: 'Bilgi Teknolojileri', hospital: 'GM', sgk: ' Evet ', payType: ' EMEKLİ  SGDP ' }),
        personRow({ no: 'S2', dept: 'Bilgi Teknolojileri', hospital: 'GM', sgk: 'Hayır', payType: 'brüt' }),
        personRow({ no: 'S3', dept: 'Bilgi Teknolojileri', hospital: 'GM', sgk: null, payType: 'Doğrudan Maliyet' }),
        personRow({ no: 'S4', dept: 'Bilgi Teknolojileri', hospital: 'GM', sgk: true, payType: 'NET' }),
      ],
    }));
    expect(errors).toEqual([]);
    expect(org.people[0]).toMatchObject({ firstName: 'Şükrü Çağlar', lastName: 'Işıkoğlu', sgkIncentive: true, payType: 'sgdp' });
    expect(org.people.map((p) => p.payType)).toEqual(['sgdp', 'gross', 'direct', 'net']);
    expect(org.people.map((p) => p.sgkIncentive)).toEqual([true, false, false, true]);
  });

  it('para ayrıştırma kuralları', () => {
    expect(toKurus('12.500,00')).toBe(1_250_000);
    expect(toKurus('12500')).toBe(1_250_000);
    expect(toKurus('12.500')).toBe(1_250_000);
    expect(toKurus('12500,5')).toBe(1_250_050);
    expect(toKurus(' ₺ 1.234.567,89 ')).toBe(123_456_789);
    expect(toKurus('12 500,00 TL')).toBe(1_250_000);
    expect(toKurus(12500.5)).toBe(1_250_050);
    expect(toKurus(0)).toBe(0);
    // belirsiz ya da geçersiz → null (biçim hatası)
    for (const bad of ['12,500.00', '12.50', '12500.50', '12,500', '-5', 'abc', '', '1,234', '12.500,001', 12.345, -1, true]) {
      expect(toKurus(bad as never), String(bad)).toBeNull();
    }
  });

  // Final fix wave F-A2: içe aktarma da canlı ve senaryoyla aynı ücret tavanını uygular (10^11 kuruş = 1 milyar ₺).
  it('para tavanı: 1.000.000.000,00 ₺ kabul, üstü biçim hatası (null)', () => {
    expect(toKurus('1.000.000.000,00')).toBe(100_000_000_000);
    expect(toKurus(1_000_000_000)).toBe(100_000_000_000);
    expect(toKurus('1.000.000.000,01')).toBeNull();
    expect(toKurus(1_000_000_000.01)).toBeNull();
    expect(toKurus('90.071.992.547.409,91')).toBeNull();
  });

  it('tarih ayrıştırma kuralları', () => {
    expect(toIsoDate('1.3.2019')).toBe('2019-03-01');
    expect(toIsoDate(' 01.03.2019 ')).toBe('2019-03-01');
    expect(toIsoDate(new Date(Date.UTC(2020, 1, 29)))).toBe('2020-02-29');
    for (const bad of ['31.02.2019', '2019-02-30', '29.02.2019', '01/03/2019', '2019-3-1', 'dün', 43525, '00.01.2019']) {
      expect(toIsoDate(bad as never), String(bad)).toBeNull();
    }
  });

  it('evet/hayır ve ücret tipi kuralları', () => {
    for (const y of ['Evet', 'evet', 'E', 'e', 'true', 'TRUE', '1', 1, true]) expect(toBool(y as never), String(y)).toBe(true);
    for (const n of ['Hayır', 'HAYIR', 'hayir', 'H', 'false', '0', 0, false]) expect(toBool(n as never), String(n)).toBe(false);
    expect(toBool('belki')).toBeNull();
    expect(toPayType('Net')).toBe('net');
    expect(toPayType('emeklisgdp')).toBe('sgdp');
    expect(toPayType('Brüt')).toBe('gross');
    expect(toPayType('doğrudan maliyet')).toBe('direct');
    expect(toPayType('gross')).toBeNull();
  });

  it('efor: "%60", 40 sayısı, yüzde biçimli 0,5 hücresi; eforu olmayan kişi kadro hastanesine %100', async () => {
    const r = await parseAndMerge({
      ...BASE,
      Personel: [
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM' }),
        personRow({ no: 'S2', dept: 'Bilgi Teknolojileri', hospital: 'GM' }),
        personRow({ no: 'S3', dept: 'Bilgi Teknolojileri', hospital: 'MRK' }),
      ],
      Efor: [['S1', 'GM', '%60'], ['S1', 'MRK', 40], ['S2', 'GM', 0.5], ['S2', 'MRK', '50,0']],
      numFmt: { 'Efor!C4': '0%' },
    });
    expect(r.errors).toEqual([]);
    const h = (code: string) => r.state.hospitals.find((x) => x.code === code)!.id;
    const by = (no: string) => r.state.people.find((p) => p.employeeNo === no)!;
    expect(by('S1').effort).toEqual([{ hospitalId: h('GM'), bp: 6000 }, { hospitalId: h('MRK'), bp: 4000 }]);
    expect(by('S2').effort).toEqual([{ hospitalId: h('GM'), bp: 5000 }, { hospitalId: h('MRK'), bp: 5000 }]);
    expect(by('S3').effort).toEqual([{ hospitalId: h('MRK'), bp: 10000 }]);
  });
});

describe('hatalar doğru sayfa/satır/sütunla', () => {
  it('zorunlu boş alan', async () => {
    const r = await parseAndMerge({
      ...BASE,
      Personel: [personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM' }), personRow({ no: 'S2', first: '  ', dept: 'Bilgi Teknolojileri', hospital: 'GM' })],
    });
    expect(r.errors).toContainEqual(expect.objectContaining({ sheet: 'Personel', row: 3, column: 'Ad', code: 'required' }));
  });

  it('efor toplamı %99,5', async () => {
    const r = await parseAndMerge({
      ...BASE,
      Personel: [personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM' })],
      Efor: [['S1', 'GM', '59,5'], ['S1', 'MRK', 40]],
    });
    expect(r.errors).toEqual([expect.objectContaining({ sheet: 'Efor', row: 2, column: 'Yüzde', code: 'effortSum' })]);
    expect(r.errors[0]!.message).toContain('99,5');
  });

  it('bilinmeyen birim, departman ve hastane', async () => {
    const r = await parseAndMerge({
      ...BASE,
      Personel: [
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', unit: 'Olmayan Birim', hospital: 'GM' }),
        personRow({ no: 'S2', dept: 'Olmayan Departman', hospital: 'GM' }),
        personRow({ no: 'S3', dept: 'Bilgi Teknolojileri', hospital: 'XXX' }),
      ],
    });
    expect(r.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ sheet: 'Personel', row: 2, column: 'Birim', code: 'unknownRef' }),
      expect.objectContaining({ sheet: 'Personel', row: 3, column: 'Departman', code: 'unknownRef' }),
      expect.objectContaining({ sheet: 'Personel', row: 4, column: 'Kadro Hastanesi Kodu', code: 'unknownRef' }),
    ]));
  });

  it('birim ve departman adı büyük/küçük harf ve Türkçe İ/ı duyarsız eşleşir', async () => {
    const r = await parseAndMerge({
      ...BASE,
      Personel: [personRow({ no: 'S1', dept: 'BİLGİ TEKNOLOJİLERİ', unit: ' altyapı ', hospital: 'gm' })],
    });
    expect(r.errors).toEqual([]);
    expect(r.state.people[0]!.unitId).toBe(r.state.units[0]!.id);
  });

  it('yinelenen sicil', async () => {
    const r = await parseAndMerge({
      ...BASE,
      Personel: [
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM' }),
        personRow({ no: 'S2', dept: 'Bilgi Teknolojileri', hospital: 'GM' }),
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM' }),
      ],
    });
    expect(r.errors).toContainEqual(expect.objectContaining({ sheet: 'Personel', row: 4, column: 'Sicil No', code: 'duplicate' }));
  });

  it('yönetici döngüsü (S1 → S2 → S3 → S1)', async () => {
    const r = await parseAndMerge({
      ...BASE,
      Personel: [
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM', manager: 'S2' }),
        personRow({ no: 'S2', dept: 'Bilgi Teknolojileri', hospital: 'GM', manager: 'S3' }),
        personRow({ no: 'S3', dept: 'Bilgi Teknolojileri', hospital: 'GM', manager: 'S1' }),
        personRow({ no: 'S4', dept: 'Bilgi Teknolojileri', hospital: 'GM', manager: 'S1' }),
      ],
    });
    const cyc = r.errors.filter((e) => e.code === 'cycle');
    expect(cyc.map((e) => [e.sheet, e.row, e.column])).toEqual([['Personel', 2, 'Yönetici Sicil No'], ['Personel', 3, 'Yönetici Sicil No'], ['Personel', 4, 'Yönetici Sicil No']]);
  });

  it('biçim hataları: belirsiz tutar, olmayan tarih, bilinmeyen ücret tipi; mesajda tutar yok', async () => {
    const r = await parseAndMerge({
      ...BASE,
      Personel: [
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM', amount: '98,765.43' }),
        personRow({ no: 'S2', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '31.02.2019' }),
        personRow({ no: 'S3', dept: 'Bilgi Teknolojileri', hospital: 'GM', payType: 'Saatlik' }),
      ],
    });
    expect(r.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ sheet: 'Personel', row: 2, column: 'Tutar (₺, aylık)', code: 'format' }),
      expect.objectContaining({ sheet: 'Personel', row: 3, column: 'İşe Başlama (GG.AA.YYYY)', code: 'format' }),
      expect.objectContaining({ sheet: 'Personel', row: 4, column: 'Ücret Tipi', code: 'format' }),
    ]));
    expect(JSON.stringify(r.errors)).not.toMatch(/98|765/);
  });

  it('eksik sayfa ve beklenmeyen başlık', async () => {
    const a = await parseWorkbook(await buildBook({ ...BASE, omit: ['Birimler'] }));
    expect(a.errors).toContainEqual(expect.objectContaining({ sheet: 'Birimler', code: 'required' }));
    // Efor sayfası isteğe bağlı (karar: yoksa var olan kişilerin eforu korunur).
    const e = await parseWorkbook(await buildBook({ ...BASE, omit: ['Efor'] }));
    expect(e.errors).toEqual([]);

    const wb = await readBook(await buildBook({ ...BASE }));
    wb.getWorksheet('Personel')!.getCell('B1').value = 'İsim';
    const b = await parseWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(b.errors).toContainEqual(expect.objectContaining({ sheet: 'Personel', row: 1, column: 'Ad', code: 'format' }));
  });
});

describe('formül hücresi değerlendirilmez', () => {
  it('önbellekli sonuç kullanılır; sonuç yoksa biçim hatası', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...BASE,
      Personel: [
        // Formül 10002 verirdi; önbellekteki 12500 kullanılır (formül hesaplanmaz).
        personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'GM', amount: { formula: '10000+2', result: 12500 } }),
        personRow({ no: 'S2', dept: 'Bilgi Teknolojileri', hospital: 'GM', amount: { formula: 'K2*2' } as never }),
        personRow({ no: 'S3', dept: 'Bilgi Teknolojileri', hospital: 'GM', first: { formula: 'HYPERLINK("http://x","tık")', result: 'Ali' } }),
      ],
    }));
    expect(org.people.find((p) => p.employeeNo === 'S1')!.payAmount).toBe(1_250_000);
    expect(org.people.find((p) => p.employeeNo === 'S3')!.firstName).toBe('Ali');
    expect(errors).toEqual([expect.objectContaining({ sheet: 'Personel', row: 3, column: 'Tutar (₺, aylık)', code: 'format' })]);
  });
});

describe('dosya kapsayıcısı', () => {
  it('zip olmayan içerik reddedilir', async () => {
    await expect(parseWorkbook(Buffer.from('Sicil No;Ad\nS1;Ali\n'))).rejects.toMatchObject({ status: 400, code: 'invalidFile' });
    await expect(parseWorkbook(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]))).rejects.toMatchObject({ status: 400 });
  });

  /** En küçük zip üreticisi (CRC denetlenmez; koruma exceljs'ten önce çalışır). */
  function zip(entries: { name: string; data: Buffer; declared?: number; store?: boolean }[]): Buffer {
    const locals: Buffer[] = [];
    const centrals: Buffer[] = [];
    let off = 0;
    for (const e of entries) {
      const comp = e.store ? e.data : deflateRawSync(e.data);
      const name = Buffer.from(e.name);
      const size = e.declared ?? e.data.length;
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(e.store ? 0 : 8, 8);
      lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(name.length, 26);
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(e.store ? 0 : 8, 10);
      ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(size, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
      locals.push(lh, name, comp);
      centrals.push(ch, name);
      off += 30 + name.length + comp.length;
    }
    const cd = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
    return Buffer.concat([...locals, cd, eocd]);
  }
  const base = () => [
    { name: '[Content_Types].xml', data: Buffer.from('<Types/>') },
    { name: 'xl/workbook.xml', data: Buffer.from('<workbook/>') },
  ];

  it('sıkıştırma bombası, bildirilenden büyük açılan girdi ve makro reddedilir; düzgün kapsayıcı geçer', () => {
    expect(() => assertSafeXlsx(zip(base()))).not.toThrow();
    // 65 MB sıfır → birkaç yüz KB; toplam açılmış sınır 64 MB.
    expect(() => assertSafeXlsx(zip([...base(), { name: 'xl/worksheets/sheet1.xml', data: Buffer.alloc(65 * 1024 * 1024) }])))
      .toThrow(expect.objectContaining({ status: 400, code: 'invalidFile' }));
    // Bildirilen boyut küçük, gerçek açılım büyük (JSZip'in açtıktan sonra yakaladığı durum burada önceden reddedilir).
    expect(() => assertSafeXlsx(zip([...base(), { name: 'xl/sharedStrings.xml', data: Buffer.alloc(1024 * 1024), declared: 100 }])))
      .toThrow(expect.objectContaining({ code: 'invalidFile' }));
    expect(() => assertSafeXlsx(zip([...base(), { name: 'xl/vbaProject.bin', data: Buffer.from('macro') }])))
      .toThrow(expect.objectContaining({ code: 'invalidFile' }));
    expect(() => assertSafeXlsx(zip([{ name: 'a.txt', data: Buffer.from('x') }]))).toThrow(expect.objectContaining({ code: 'invalidFile' }));
    expect(() => assertSafeXlsx(zip([...base(), { name: 'x.xml', data: Buffer.from('abc'), declared: 5, store: true }])))
      .toThrow(expect.objectContaining({ code: 'invalidFile' }));
  });

  it('bozuk zip reddedilir (yalnız imza doğru)', async () => {
    await expect(parseWorkbook(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(200, 7)]))).rejects.toMatchObject({ status: 400, code: 'invalidFile' });
  });
});

describe('içe aktarma birleştirme (canlıya karşı)', () => {
  const live = (): OrgState => ({
    version: 3, rootName: 'Genel Müdürlük',
    hospitals: [{ id: 'h-gm', code: 'GM', name: 'Genel Müdürlük', isDistributor: true, sortOrder: 0 }],
    departments: [{ id: 'd-bt', name: 'Bilgi Teknolojileri', description: 'eski', accent: '#2f6fb0', headPersonId: 'p-1' }],
    units: [{ id: 'u-alt', departmentId: 'd-bt', name: 'Altyapı', description: 'eski', headPersonId: null }],
    people: [
      { id: 'p-1', employeeNo: 'S1', firstName: 'Ali', lastName: 'Kaya', title: 'Müdür', payType: 'net', payAmount: 5_000_000, sgkIncentive: false,
        specialCase: null, departmentId: 'd-bt', unitId: null, managerId: null, payrollHospitalId: 'h-gm', startDate: '2015-01-01', hasPhoto: true,
        active: true, effort: [{ hospitalId: 'h-gm', bp: 10000 }], rdBp: 0 },
      { id: 'p-2', employeeNo: 'S2', firstName: 'Ayşe', lastName: 'Demir', title: 'Uzman', payType: 'net', payAmount: 3_000_000, sgkIncentive: false,
        specialCase: null, departmentId: 'd-bt', unitId: 'u-alt', managerId: 'p-1', payrollHospitalId: 'h-gm', startDate: '2018-01-01', hasPhoto: false,
        active: true, effort: [{ hospitalId: 'h-gm', bp: 10000 }], rdBp: 0 },
      { id: 'p-3', employeeNo: 'S3', firstName: 'Can', lastName: 'Öz', title: 'Uzman', payType: 'net', payAmount: 2_000_000, sgkIncentive: false,
        specialCase: null, departmentId: 'd-bt', unitId: null, managerId: null, payrollHospitalId: 'h-gm', startDate: '2017-01-01', hasPhoto: false,
        active: false, effort: [{ hospitalId: 'h-gm', bp: 10000 }], rdBp: 0 },
    ],
  });

  it('sicille günceller, eşleşmeyeni ekler, dosyada olmayanı silmez (missingFromFile), pasifi yeniden işe alır', async () => {
    const r = await parseAndMerge({
      Hastaneler: [['gm', 'Genel Müdürlük', 'Evet', 0]],
      Departmanlar: [['bilgi teknolojileri', 'yeni açıklama', 'S1']],
      Birimler: [['Bilgi Teknolojileri', 'ALTYAPI', 'eski', null], ['Bilgi Teknolojileri', 'Destek', 'Yardım masası', 'S4']],
      Personel: [
        personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '01.01.2015', amount: '50.000,00' }),
        personRow({ no: 'S3', first: 'Can', last: 'Öz', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '01.01.2017', amount: '21.000', manager: 'S1' }),
        personRow({ no: 'S4', first: 'Deniz', last: 'Ak', dept: 'Bilgi Teknolojileri', unit: 'Destek', hospital: 'GM', manager: 'S2' }),
      ],
    }, live());
    expect(r.errors).toEqual([]);
    expect(r.summary).toMatchObject({ add: 1, update: 1, unchanged: 1, missingFromFile: ['S2'], reactivated: ['S3'] });
    // Yalnız güncellenen kişiler; alan adları Türkçe sütun etiketi; tutar değeri yok, yalnız "Tutar".
    expect(r.summary.changes).toEqual([{ employeeNo: 'S3', fields: ['Yönetici Sicil No', 'Tutar', 'Yeniden işe alım'] }]);
    expect(r.summary.structure).toEqual({
      hospitals: { add: 0, update: 0, unchanged: 1 },
      departments: { add: 0, update: 1, unchanged: 0 },
      units: { add: 1, update: 0, unchanged: 1 },
    });
    const s = r.state;
    expect(s.hospitals).toHaveLength(1);
    expect(s.hospitals[0]!.code).toBe('GM'); // kimlik anahtarı canlıdaki yazımıyla kalır
    expect(s.departments[0]).toMatchObject({ id: 'd-bt', description: 'yeni açıklama', accent: '#2f6fb0', headPersonId: 'p-1' });
    const p1 = s.people.find((p) => p.employeeNo === 'S1')!;
    expect(p1).toMatchObject({ id: 'p-1', hasPhoto: true, active: true });
    const p2 = s.people.find((p) => p.employeeNo === 'S2')!;
    expect(p2).toMatchObject({ id: 'p-2', active: true, managerId: 'p-1' }); // dokunulmadı
    const p3 = s.people.find((p) => p.employeeNo === 'S3')!;
    expect(p3).toMatchObject({ id: 'p-3', active: true, managerId: 'p-1', payAmount: 2_100_000 });
    const p4 = s.people.find((p) => p.employeeNo === 'S4')!;
    expect(p4.id).toMatch(/^id-/);
    expect(p4).toMatchObject({ managerId: 'p-2', unitId: s.units.find((u) => u.name === 'Destek')!.id, hasPhoto: false, active: true });
    expect(s.units.find((u) => u.name === 'Destek')!.headPersonId).toBe(p4.id);
  });

  it('var olan kişi: Efor satırı yoksa özel efor korunur; kadro değişip efor varsayılansa yeni hastaneye %100', async () => {
    const l = live();
    l.hospitals.push({ id: 'h-mrk', code: 'MRK', name: 'Merkez', isDistributor: false, sortOrder: 1 },
      { id: 'h-kzy', code: 'KZY', name: 'Kuzey', isDistributor: false, sortOrder: 2 });
    const custom = [{ hospitalId: 'h-gm', bp: 5000 }, { hospitalId: 'h-mrk', bp: 3000 }, { hospitalId: 'h-kzy', bp: 2000 }];
    l.people[0]!.effort = custom; // S1: özel 3 hastaneli efor
    const rows = [
      // S1: aynı kadro, Efor satırı yok → özel efor korunur
      personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '01.01.2015', amount: '50.000,00' }),
      // S2: kadro GM → MRK, eforu varsayılan → MRK %100
      personRow({ no: 'S2', first: 'Ayşe', last: 'Demir', title: 'Uzman', dept: 'Bilgi Teknolojileri', unit: 'Altyapı', manager: 'S1', hospital: 'MRK', start: '01.01.2018', amount: '30.000,00' }),
    ];
    for (const omit of [[], ['Efor']] as const) {
      const r = await parseAndMerge({ Hastaneler: [], Departmanlar: [], Birimler: [], Personel: rows, omit: [...omit] }, l);
      expect(r.errors).toEqual([]);
      expect(r.state.people.find((p) => p.employeeNo === 'S1')!.effort).toEqual(custom);
      expect(r.state.people.find((p) => p.employeeNo === 'S2')!.effort).toEqual([{ hospitalId: 'h-mrk', bp: 10000 }]);
      expect(r.summary).toMatchObject({ update: 1, unchanged: 1 });
      expect(r.summary.changes).toEqual([{ employeeNo: 'S2', fields: ['Kadro Hastanesi Kodu', 'Efor'] }]);
    }
    // Kadro değişir ama efor özel → efor korunur (alan modelindeki setPayrollHospital kuralı).
    const r2 = await parseAndMerge({
      Hastaneler: [], Departmanlar: [], Birimler: [],
      Personel: [personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: 'Bilgi Teknolojileri', hospital: 'KZY', start: '01.01.2015', amount: '50.000,00' })],
    }, l);
    expect(r2.state.people.find((p) => p.employeeNo === 'S1')!.effort).toEqual(custom);
    expect(r2.summary.changes).toEqual([{ employeeNo: 'S1', fields: ['Kadro Hastanesi Kodu'] }]);
  });

  it('ayrılmış ve dosyada olmayan yönetici → unknownRef', async () => {
    const r = await parseAndMerge({
      Hastaneler: [], Departmanlar: [], Birimler: [],
      Personel: [personRow({ no: 'S9', dept: 'Bilgi Teknolojileri', hospital: 'GM', manager: 'S3' })],
    }, live());
    expect(r.errors).toEqual([expect.objectContaining({ sheet: 'Personel', row: 2, column: 'Yönetici Sicil No', code: 'unknownRef' })]);
  });
});

describe('şablon', () => {
  it('beş veri sayfası + Açıklama; başlıklar ayrıştırıcıyla uyumlu; boş şablon hatasız', async () => {
    const buf = await buildTemplate();
    const wb = await readBook(buf);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Hastaneler', 'Departmanlar', 'Birimler', 'Personel', 'Efor', 'Açıklama']);
    expect(sheetRows(wb, 'Personel')[0]).toEqual([
      'Sicil No', 'Ad', 'Soyad', 'Görev', 'Departman', 'Birim', 'Yönetici Sicil No', 'Kadro Hastanesi Kodu',
      'İşe Başlama (GG.AA.YYYY)', 'Ücret Tipi', 'Tutar (₺, aylık)', 'SGK Teşviki (Evet/Hayır)', 'Özel Durum', 'ARGE %',
    ]);
    const help = sheetRows(wb, 'Açıklama').flat().filter((x) => typeof x === 'string').join('\n');
    expect(help).toContain('TC kimlik');
    expect(help).toContain('Doğrudan Maliyet');
    expect(help).toContain('Emekli SGDP');
    const r = await parseWorkbook(buf);
    expect(r.errors).toEqual([]);
    expect(r.org.people).toEqual([]);
  });
});

describe('safeCell', () => {
  it('formül başlatan karakterler kaçışlanır', () => {
    expect(safeCell('=HYPERLINK("http://x","tık")')).toBe(`'=HYPERLINK("http://x","tık")`);
    for (const c of ['=', '+', '-', '@', '\t', '\r']) expect(safeCell(`${c}1`)).toBe(`'${c}1`);
    expect(safeCell('Şükrü Çağlar')).toBe('Şükrü Çağlar');
    expect(safeCell('')).toBe('');
  });
});

describe('işe başlama boş bırakılabilir (kullanıcı kararı 2026-12-09)', () => {
  it('boş hücre: yeni kişide tarih null, var olan kişide eski tarih korunur; hata yok', async () => {
    const live: OrgState = {
      version: 1, rootName: 'Genel Müdürlük',
      hospitals: [{ id: 'h-gm', code: 'GM', name: 'Genel Müdürlük', isDistributor: false, sortOrder: 0 }],
      departments: [{ id: 'd-bt', name: 'Bilgi Teknolojileri', description: '', accent: '', headPersonId: null }],
      units: [],
      people: [{ id: 'p-1', employeeNo: 'S1', firstName: 'Ali', lastName: 'Kaya', title: 'Müdür', payType: 'net', payAmount: 3_000_000,
        sgkIncentive: false, specialCase: null, departmentId: 'd-bt', unitId: null, managerId: null, payrollHospitalId: 'h-gm',
        startDate: '2015-01-01', hasPhoto: false, active: true, effort: [{ hospitalId: 'h-gm', bp: 10000 }], rdBp: 0 }],
    };
    const r = await parseAndMerge({
      Hastaneler: [['GM', 'Genel Müdürlük', 'Hayır', 0]],
      Departmanlar: [['Bilgi Teknolojileri', '', null]],
      Personel: [
        personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '', amount: '30.000,00' }),
        personRow({ no: 'S2', first: 'Ayşe', last: 'Demir', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '' }),
      ],
    }, live);
    expect(r.errors).toEqual([]);
    expect(r.org.people.map((p) => p.startDate)).toEqual([null, null]);
    const byNo = new Map(r.state.people.map((p) => [p.employeeNo, p]));
    expect(byNo.get('S1')!.startDate).toBe('2015-01-01');
    expect(byNo.get('S2')!.startDate).toBeNull();
  });
});

describe('isteğe bağlı ARGE % sütunu (14. sütun)', () => {
  const DEPT = 'Bilgi Teknolojileri';
  const liveWith = (rdBp: number): OrgState => ({
    version: 1, rootName: 'Genel Müdürlük',
    hospitals: [{ id: 'h-gm', code: 'GM', name: 'Genel Müdürlük', isDistributor: false, sortOrder: 0 }],
    departments: [{ id: 'd-bt', name: DEPT, description: '', accent: '', headPersonId: null }],
    units: [],
    people: [{ id: 'p-1', employeeNo: 'S1', firstName: 'Ali', lastName: 'Kaya', title: 'Müdür', payType: 'net', payAmount: 3_000_000,
      sgkIncentive: false, specialCase: null, departmentId: 'd-bt', unitId: null, managerId: null, payrollHospitalId: 'h-gm',
      startDate: '2015-01-01', hasPhoto: false, active: true, effort: [{ hospitalId: 'h-gm', bp: 10000 }], rdBp }],
  });
  const base = { Hastaneler: [['GM', 'Genel Müdürlük', 'Hayır', 0]], Departmanlar: [[DEPT, '', null]], Birimler: [] };

  it('Personel 13 sütun: hata yok, rdBp null', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...base, Personel: [personRow({ no: 'S1', dept: DEPT, hospital: 'GM' }), personRow({ no: 'S2', dept: DEPT, hospital: 'GM' })],
    }));
    expect(errors).toEqual([]);
    expect(org.people.map((p) => p.rdBp)).toEqual([null, null]);
  });

  it('Personel 14 sütun ARGE %: "40" → 4000, "%12,5" → 1250, 0,25 (yüzde hücre) → 2500, 0 → 0, boş → null', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...base, personelExtraHeader: 'ARGE %',
      Personel: [
        personRow({ no: 'S1', dept: DEPT, hospital: 'GM', arge: '40' }),
        personRow({ no: 'S2', dept: DEPT, hospital: 'GM', arge: '%12,5' }),
        personRow({ no: 'S3', dept: DEPT, hospital: 'GM', arge: 0.25 }),
        personRow({ no: 'S4', dept: DEPT, hospital: 'GM', arge: 0 }),
        personRow({ no: 'S5', dept: DEPT, hospital: 'GM', arge: null }),
        personRow({ no: 'S6', dept: DEPT, hospital: 'GM', arge: 12.5 }),
        personRow({ no: 'S7', dept: DEPT, hospital: 'GM', arge: '100' }),
      ],
      numFmt: { 'Personel!N4': '0%' },
    }));
    expect(errors).toEqual([]);
    expect(org.people.map((p) => p.rdBp)).toEqual([4000, 1250, 2500, 0, null, 1250, 10000]);
  });

  it('ARGE % 101, -5, "12,55", "abc" → format hatası, satır ve sütun adıyla; tutar hata iletisinde yok', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...base, personelExtraHeader: 'ARGE %',
      Personel: ['101', '-5', '12,55', 'abc'].map((arge, i) => personRow({ no: `S${i}`, dept: DEPT, hospital: 'GM', arge, amount: '77.777,77' })),
    }));
    expect(org.people).toEqual([]);
    expect(errors.map((e) => [e.sheet, e.row, e.column, e.code])).toEqual([2, 3, 4, 5].map((row) => ['Personel', row, 'ARGE %', 'format']));
    for (const e of errors) { expect(e.message).toMatch(/ARGE/); expect(e.message).not.toMatch(/77\.?777/); }
  });

  it('14. sütun ilgisiz başlıkla ("Not") eskisi gibi yok sayılır: hata yok, satırlar okunur, rdBp null', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...base, personelExtraHeader: 'Not',
      Personel: [personRow({ no: 'S1', dept: DEPT, hospital: 'GM', arge: 'bir not' }), personRow({ no: 'S2', dept: DEPT, hospital: 'GM', arge: 'abc' })],
    }));
    expect(errors).toEqual([]);
    expect(org.people.map((p) => [p.employeeNo, p.rdBp])).toEqual([['S1', null], ['S2', null]]);
  });

  it('14. sütun "ARGE oranı" gibi arge ile başlayan ama tam eşleşmeyen başlıkta format hatası kalır', async () => {
    const { errors } = await parseWorkbook(await buildBook({
      ...base, personelExtraHeader: 'ARGE oranı', Personel: [personRow({ no: 'S1', dept: DEPT, hospital: 'GM', arge: '40' })],
    }));
    expect(errors).toEqual([expect.objectContaining({ sheet: 'Personel', row: 1, column: 'ARGE %', code: 'format' })]);
  });

  it('hata sıralaması: aynı satırda önceki sütunun hatası ARGE % hatasından önce gelir', () => {
    const e = (column: string) => ({ sheet: 'Personel', row: 2, column, code: 'format' as const, message: 'x' });
    expect(sortErrors([e('ARGE %'), e('Tutar (₺, aylık)'), e('Sicil No')]).map((x) => x.column)).toEqual(['Sicil No', 'Tutar (₺, aylık)', 'ARGE %']);
  });

  it('14. sütun başlığı farklıysa ("ARGE") hata; satırlar okunmaz', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...base, personelExtraHeader: 'ARGE', Personel: [personRow({ no: 'S1', dept: DEPT, hospital: 'GM', arge: '40' })],
    }));
    expect(errors).toEqual([expect.objectContaining({ sheet: 'Personel', row: 1, column: 'ARGE %', code: 'format' })]);
    expect(org.people).toEqual([]);
  });

  it('başlık büyük/küçük harf ve boşluk farkı kabul edilir ("arge  %")', async () => {
    const { org, errors } = await parseWorkbook(await buildBook({
      ...base, personelExtraHeader: ' arge  % ', Personel: [personRow({ no: 'S1', dept: DEPT, hospital: 'GM', arge: '40' })],
    }));
    expect(errors).toEqual([]);
    expect(org.people[0]!.rdBp).toBe(4000);
  });

  it('var olan kişi, sütun yok → rdBp korunur; boş hücre de korur; değer varsa değişir ve önizlemede "ARGE %" listelenir', async () => {
    const live = liveWith(3000);
    const same = await parseAndMerge({ ...base, Personel: [personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: DEPT, hospital: 'GM', start: '01.01.2015' })] }, live);
    expect(same.errors).toEqual([]);
    expect(same.state.people[0]!.rdBp).toBe(3000);
    expect(same.summary).toMatchObject({ update: 0, unchanged: 1 });
    const blank = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: DEPT, hospital: 'GM', start: '01.01.2015', arge: null })] }, live);
    expect(blank.state.people[0]!.rdBp).toBe(3000);
    expect(blank.summary).toMatchObject({ update: 0, unchanged: 1 });
    const set = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: DEPT, hospital: 'GM', start: '01.01.2015', arge: '55' })] }, live);
    expect(set.state.people[0]!.rdBp).toBe(5500);
    expect(set.summary.changes).toEqual([{ employeeNo: 'S1', fields: ['ARGE %'] }]);
    const zero = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: DEPT, hospital: 'GM', start: '01.01.2015', arge: 0 })] }, live);
    expect(zero.state.people[0]!.rdBp).toBe(0);
  });

  it('yeni kişi, sütun yok → 0; sütun var → değer', async () => {
    const none = await parseAndMerge({ ...base, Personel: [personRow({ no: 'S9', dept: DEPT, hospital: 'GM' })] });
    expect(none.errors).toEqual([]);
    expect(none.state.people[0]!.rdBp).toBe(0);
    const some = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [personRow({ no: 'S9', dept: DEPT, hospital: 'GM', arge: '%12,5' })] });
    expect(some.state.people[0]!.rdBp).toBe(1250);
  });

  it('ARGE % ayrıştırıcı: en çok bir ondalık, 0 dahil, 100 üst sınır', () => {
    expect(toRdBp('0')).toBe(0);
    expect(toRdBp('%100')).toBe(10000);
    expect(toRdBp('100,1')).toBeNull();
    expect(toRdBp('12.5')).toBe(1250);
    expect(toRdBp('12,50')).toBeNull();
    expect(toRdBp(0.125, true)).toBe(1250);
    expect(toRdBp(0.1234, true)).toBeNull();
    expect(toRdBp(true)).toBeNull();
  });
});

describe('ARGE hastanesi işareti (isRd) içe aktarmada korunur (2026-12-10)', () => {
  it('Hastaneler sayfasında olan hastanenin işareti kalır; yeni hastane işaretsiz', async () => {
    const live: OrgState = {
      ...EMPTY,
      hospitals: [{ id: 'h-mrk', code: 'MRK', name: 'Merkez', isDistributor: false, sortOrder: 1, isRd: true }],
    };
    const r = await parseAndMerge({ ...BASE, Personel: [personRow({ no: 'S1', dept: 'Bilgi Teknolojileri', hospital: 'MRK' })] }, live);
    expect(r.errors).toEqual([]);
    expect(r.state.hospitals.find((h) => h.code === 'MRK')!.isRd).toBe(true);
    expect(r.state.hospitals.find((h) => h.code === 'GM')!.isRd ?? false).toBe(false);
  });
});

// ---- Kural A (kullanıcı 2026-12-10): hastane eforu + ARGE = %100; Excel'de ARGE sütunu yoksa kayıtlı ARGE sayılır ----
describe('Kural A: Excel içe aktarmada efor + ARGE = %100', () => {
  const DEPT = 'Bilgi Teknolojileri';
  const hospitals: OrgState['hospitals'] = [
    { id: 'h-gm', code: 'GM', name: 'Genel Müdürlük', isDistributor: false, sortOrder: 0 },
    { id: 'h-mrk', code: 'MRK', name: 'Merkez Hastanesi', isDistributor: false, sortOrder: 1 },
  ];
  const liveWith = (effort: { hospitalId: string; bp: number }[], rdBp: number): OrgState => ({
    version: 1, rootName: 'Genel Müdürlük', hospitals, departments: [{ id: 'd-bt', name: DEPT, description: '', accent: '', headPersonId: null }], units: [],
    people: [{ id: 'p-1', employeeNo: 'S1', firstName: 'Ali', lastName: 'Kaya', title: 'Müdür', payType: 'net', payAmount: 3_000_000,
      sgkIncentive: false, specialCase: null, departmentId: 'd-bt', unitId: null, managerId: null, payrollHospitalId: 'h-gm',
      startDate: '2015-01-01', hasPhoto: false, active: true, effort, rdBp }],
  });
  const base = { Hastaneler: [['GM', 'Genel Müdürlük', 'Hayır', 0], ['MRK', 'Merkez Hastanesi', 'Hayır', 1]], Departmanlar: [[DEPT, '', null]], Birimler: [] };
  const ali = (arge?: Cell) => personRow({ no: 'S1', first: 'Ali', last: 'Kaya', title: 'Müdür', dept: DEPT, hospital: 'GM', start: '01.01.2015', ...(arge === undefined ? {} : { arge }) });

  it('14 sütunlu dosya: efor %60 + ARGE %40 geçerli; efor %100 + ARGE %40 Efor satırında effortSum (iletide yüzdeler, tutar yok)', async () => {
    const ok = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [personRow({ no: 'S9', dept: DEPT, hospital: 'GM', arge: '40' })], Efor: [['S9', 'GM', 60]] });
    expect(ok.errors).toEqual([]);
    expect(ok.state.people[0]).toMatchObject({ rdBp: 4000, effort: [{ hospitalId: expect.any(String), bp: 6000 }] });
    const bad = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [personRow({ no: 'S9', dept: DEPT, hospital: 'GM', arge: '40', amount: '45.678,00' })], Efor: [['S9', 'GM', 100]] });
    expect(bad.errors).toEqual([expect.objectContaining({ sheet: 'Efor', row: 2, column: 'Yüzde', code: 'effortSum' })]);
    expect(bad.errors[0]!.message).toBe('S9 için efor toplamı %100 ve ARGE %40; birlikte tam %100 olmalı');
    expect(bad.errors[0]!.message).not.toContain('45');
  });

  it('13 sütunlu eski dosya, kayıtlı ARGE 0: bugünkü gibi (efor %100 geçerli, %99,5 eski iletiyle hata)', async () => {
    const live = liveWith([{ hospitalId: 'h-gm', bp: 10000 }], 0);
    const ok = await parseAndMerge({ ...base, Personel: [ali()], Efor: [['S1', 'GM', 60], ['S1', 'MRK', 40]] }, live);
    expect(ok.errors).toEqual([]);
    expect(ok.state.people[0]).toMatchObject({ rdBp: 0, effort: [{ hospitalId: 'h-gm', bp: 6000 }, { hospitalId: 'h-mrk', bp: 4000 }] });
    const bad = await parseAndMerge({ ...base, Personel: [ali()], Efor: [['S1', 'GM', '99,5']] }, live);
    expect(bad.errors).toEqual([expect.objectContaining({ sheet: 'Efor', row: 2, column: 'Yüzde', code: 'effortSum', message: 'S1 için efor toplamı %99,5; tam %100 olmalı' })]);
  });

  it('ARGE sütunu yoksa kayıtlı ARGE sayılır: kayıtlı %40 iken Efor %100 hata, %60 geçerli', async () => {
    const live = liveWith([{ hospitalId: 'h-gm', bp: 6000 }], 4000);
    const bad = await parseAndMerge({ ...base, Personel: [ali()], Efor: [['S1', 'GM', 100]] }, live);
    expect(bad.errors).toEqual([expect.objectContaining({ sheet: 'Efor', column: 'Yüzde', code: 'effortSum' })]);
    const ok = await parseAndMerge({ ...base, Personel: [ali()], Efor: [['S1', 'GM', 30], ['S1', 'MRK', 30]] }, live);
    expect(ok.errors).toEqual([]);
    expect(ok.state.people[0]).toMatchObject({ rdBp: 4000, effort: [{ hospitalId: 'h-gm', bp: 3000 }, { hospitalId: 'h-mrk', bp: 3000 }] });
  });

  it('Efor satırı olmayan yeni kişi: kadroya ARGE\'den kalan pay (ARGE %40 → %60; ARGE %100 → efor boş)', async () => {
    const r = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [
      personRow({ no: 'S8', dept: DEPT, hospital: 'MRK', arge: '40' }), personRow({ no: 'S9', dept: DEPT, hospital: 'GM', arge: '100' }),
    ] });
    expect(r.errors).toEqual([]);
    const by = (no: string) => r.state.people.find((p) => p.employeeNo === no)!;
    const h = (code: string) => r.state.hospitals.find((x) => x.code === code)!.id;
    expect(by('S8')).toMatchObject({ rdBp: 4000, effort: [{ hospitalId: h('MRK'), bp: 6000 }] });
    expect(by('S9')).toMatchObject({ rdBp: 10000, effort: [] });
  });

  it('Efor satırı olmayan var olan kişi: varsayılan efor (kadroda kalan pay) yeni ARGE\'ye uyar; özel efor korunur ve ARGE değişince Personel satırında hata', async () => {
    const dflt = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [ali('25')] }, liveWith([{ hospitalId: 'h-gm', bp: 6000 }], 4000));
    expect(dflt.errors).toEqual([]);
    expect(dflt.state.people[0]).toMatchObject({ rdBp: 2500, effort: [{ hospitalId: 'h-gm', bp: 7500 }] });
    expect(dflt.summary.changes).toEqual([{ employeeNo: 'S1', fields: ['ARGE %', 'Efor'] }]);
    const custom = liveWith([{ hospitalId: 'h-gm', bp: 3000 }, { hospitalId: 'h-mrk', bp: 3000 }], 4000);
    const kept = await parseAndMerge({ ...base, Personel: [ali()] }, custom);
    expect(kept.errors).toEqual([]);
    expect(kept.state.people[0]!.effort).toEqual(custom.people[0]!.effort);
    const bad = await parseAndMerge({ ...base, personelExtraHeader: 'ARGE %', Personel: [ali('25')] }, custom);
    expect(bad.errors).toEqual([expect.objectContaining({ sheet: 'Personel', row: 2, column: 'ARGE %', code: 'effortSum' })]);
    expect(bad.errors[0]!.message).toBe('S1 için efor toplamı %60 ve ARGE %25; birlikte tam %100 olmalı (Efor sayfasına kişinin hastane paylarını yazın)');
  });
});

describe('dışa aktarma: Efor Dağılımı metninde ARGE payı (2026-12-10)', () => {
  it('"GM %30, MRK %30, ARGE %40"; ARGE 0 iken metin eskisi gibi', async () => {
    const { staffWorkbook } = await import('./export.ts');
    const s: OrgState = {
      version: 1, rootName: 'X',
      hospitals: [{ id: 'h-gm', code: 'GM', name: 'Genel Müdürlük', isDistributor: false, sortOrder: 0 }, { id: 'h-mrk', code: 'MRK', name: 'Merkez', isDistributor: false, sortOrder: 1 }],
      departments: [{ id: 'd', name: 'BT', description: '', accent: '', headPersonId: null }], units: [],
      people: [
        { id: 'a', employeeNo: 'S1', firstName: 'A', lastName: 'A', title: '', payType: 'net', payAmount: 1, sgkIncentive: false, specialCase: null, departmentId: 'd',
          unitId: null, managerId: null, payrollHospitalId: 'h-gm', startDate: null, hasPhoto: false, active: true,
          effort: [{ hospitalId: 'h-gm', bp: 3000 }, { hospitalId: 'h-mrk', bp: 3000 }], rdBp: 4000 },
        { id: 'b', employeeNo: 'S2', firstName: 'B', lastName: 'B', title: '', payType: 'net', payAmount: 1, sgkIncentive: false, specialCase: null, departmentId: 'd',
          unitId: null, managerId: null, payrollHospitalId: 'h-gm', startDate: null, hasPhoto: false, active: true,
          effort: [{ hospitalId: 'h-gm', bp: 5000 }, { hospitalId: 'h-mrk', bp: 5000 }], rdBp: 0 },
        { id: 'c', employeeNo: 'S3', firstName: 'C', lastName: 'C', title: '', payType: 'net', payAmount: 1, sgkIncentive: false, specialCase: null, departmentId: 'd',
          unitId: null, managerId: null, payrollHospitalId: 'h-gm', startDate: null, hasPhoto: false, active: true, effort: [], rdBp: 10000 },
      ],
    };
    const ac = { months: null, annual: 100, monthlyAvg: 8 };
    const { buf } = await staffWorkbook(s, new Map([['a', ac], ['b', ac], ['c', ac]]), { scenarioName: null, paramsYear: 2026, raisePct: 0, date: '2026-12-10' });
    const rows = sheetRows(await readBook(buf), 'Personel');
    const col = rows[0]!.indexOf('Efor Dağılımı');
    const no = rows[0]!.indexOf('Sicil No');
    const text = (sicil: string) => rows.find((r) => r[no] === sicil)![col];
    expect(text('S1')).toBe('GM %30, MRK %30, ARGE %40');
    expect(text('S2')).toBe('GM %50, MRK %50');
    expect(text('S3')).toBe('ARGE %100');
  });
});
