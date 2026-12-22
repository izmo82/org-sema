// Sentetik örnek veri: pnpm db:seed [--small]. Gerçek kişi içermez; deterministiktir (sabit tohum).
import type { ExitParams, PayType, PayrollParams } from '@os/cost';
import { exitParamsSchema, payrollParamsSchema } from '@os/cost';
import type { Department, EffortShare, Hospital, OrgState, Person, Unit } from '@os/domain';
import { scaleEffortForRd, validateState } from '@os/domain';
import { loadConfig, type Config } from './config.ts';
import { encryptPay } from './crypto.ts';
import { assertOrgDb, createDb, withTx, type Db } from './db.ts';

const SEED = 20261207;

/**
 * 2026 bordro parametreleri, resmî kaynaklardan (erişim 2026-12-08; tablo: docs/IMPLEMENTATION_STATUS.md "Bordro
 * parametreleri 2026"). Kuruş cinsinden. `verified` false: yönetici Parametreler ekranında kaynaklarla karşılaştırıp
 * onaylar; o zamana dek maliyet ekranları uyarı bandı gösterir.
 * - Asgari ücret 33.030,00 ₺ (GİB "Asgari ücretin hesabı" 2026; ÇSGB; RG 26.12.2025/33119).
 * - SGK işçi %14 + işsizlik %1; işveren MYÖ %12 + GSS %7,5 + kısa vade %2,25 = %21,75 + işsizlik %2 (SGK İşveren Prim
 *   Oranları). 5510 m.81/ı indirimi imalat dışı 2 puan (SGK Sigorta Primi Teşvikleri 2026). SGDP işçi %7,5, işveren
 *   %22,5 + %2,25 = %24,75. Prime esas kazanç üst sınırı 297.270,00 ₺ = 9 × asgari ücret.
 * - Gelir vergisi ücret tarifesi 190.000 / 400.000 / 1.500.000 / 5.300.000 ₺ (GİB Gelir Vergisi Tarifesi 2026);
 *   damga vergisi binde 7,59 (488 s. DVK (1) s. tablo IV/1-b); asgari ücret GV ve DV istisnası (GVK 23/18, DVK).
 */
export const SEED_PARAMS_2026: PayrollParams = {
  year: 2026,
  minWageGross: 3_303_000,
  sgkCeilingMultiplier: 9,
  employee: { sgk: 0.14, unemployment: 0.01 },
  employer: { sgk: 0.2175, incentivePoints: 0.02, unemployment: 0.02 },
  sgdp: { employee: 0.075, employer: 0.2475 },
  stampTaxRate: 0.00759,
  incomeTaxBrackets: [
    { upTo: 19_000_000, rate: 0.15 },
    { upTo: 40_000_000, rate: 0.2 },
    { upTo: 150_000_000, rate: 0.27 },
    { upTo: 530_000_000, rate: 0.35 },
    { upTo: null, rate: 0.4 },
  ],
  minWageExemption: true,
  verified: false,
  sourceNote: [
    'Resmî kaynaklardan derlendi (erişim 2026-12-08); doğrulanınca "Doğrulandı" açılır.',
    'Asgari ücret 33.030,00 ₺, net 28.075,50 ₺: https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2FAsgariUcrettenYapilanKesintiler.pdf · https://www.csgb.gov.tr/poco-pages/asgari-ucret/',
    'SGK işçi %14 + işsizlik %1; işveren %21,75 (MYÖ 12 + GSS 7,5 + kısa vade 2,25) + işsizlik %2; SGDP işçi %7,5, işveren %24,75: https://www.sgk.gov.tr/Content/Post/c7812ea8-5087-413f-aeb5-d3c1d153e11a/Isveren-Prim-Oranlari-2026-01-13-04-52-38',
    'Teşvik 2 puan (5510 m.81/ı, imalat dışı; SGDP\'liye uygulanmaz): https://www.sgk.gov.tr/Download/DownloadFile?d=de85036d-ef64-49f1-834c-916a79f1a923&f=c94c643d-2190-4d85-9b14-a8c7c5d241e8.pdf',
    'PEK üst sınırı 297.270,00 ₺ = 9 × asgari ücret: https://www.sgk.gov.tr/Content/Post/2e0c9e1a-2cfe-4456-af10-49d3de0c58ba/Prime-Esas-Kazanc-Miktarlari-2026-01-14-10-35-39',
    'Gelir vergisi ücret tarifesi 190.000 / 400.000 / 1.500.000 / 5.300.000 ₺ (%15–40): https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2Fgelir-vergisi-tarifeleri%2Fgelir-vergisi-tarifesi-2026.pdf',
    'Damga vergisi binde 7,59 (DVK 1 s. tablo IV/1-b): https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=MEVZUAT_TEBLIGLER%2FUNIVERSAL%2F2025%2F488_Tablo1_01102025.pdf',
    'Asgari ücret GV ve DV istisnası (GVK 23/18): https://intvrg.gib.gov.tr/hazirbeyan/assets/pdf/DUYURU_UNIVERSAL_2026_2026_Ucret_Geliri.pdf',
  ].join('\n'),
};

/** Eski ad (Task 5 yer tutucusu); testler ve çağıranlar için aynı değer. */
export const PLACEHOLDER_PARAMS_2026: PayrollParams = SEED_PARAMS_2026;

/**
 * 2026 çıkış hakları parametreleri (2026-12-15; docs/superpowers/specs/2026-12-15-cikis-haklari-design.md). Migration
 * 018 aynı değeri yazar (db testi eşitliği denetler). `verified` false: yönetici "Çıkış hakları" ekranında kaynaklarla
 * karşılaştırıp onaylar; o zamana dek Çıkışlar ekranı uyarı gösterir.
 * - Kıdem: 1475 s. Kanun m.14 (yürürlükte): her tam yıl 30 günlük brüt, en az 1 yıl; tavan 01.01–30.06.2026
 *   64.948,77 ₺, 01.07–31.12.2026 73.729,87 ₺ (Hazine ve Maliye Bakanlığı genelgesi; ikincil kaynaklardan).
 * - İhbar: 4857 s. İK m.17: 6 aydan az 2 hafta, 6 ay–1,5 yıl 4, 1,5–3 yıl 6, 3 yıldan fazla 8 hafta.
 * - Yıllık izin: 4857 s. İK m.53: 1–5 yıl (5 dahil) 14, 5–15 yıl 20, 15 yıl ve üstü 26 gün; m.59 izin ücreti.
 */
export const SEED_EXIT_PARAMS_2026: ExitParams = {
  year: 2026,
  severanceDaysPerYear: 30,
  severanceMinYears: 1,
  severanceCeilings: [{ from: '2026-01-01', amount: 6_494_877 }, { from: '2026-07-01', amount: 7_372_987 }],
  noticeTiers: [{ minMonths: 0, weeks: 2 }, { minMonths: 6, weeks: 4 }, { minMonths: 18, weeks: 6 }, { minMonths: 36, weeks: 8 }],
  leaveTiers: [{ minYears: 1, days: 14 }, { minYears: 6, days: 20 }, { minYears: 15, days: 26 }],
  unusedLeaveYears: 1,
  verified: false,
  sourceNote: [
    'Kaynaklardan derlendi (erişim 2026-12-15); resmî metinle karşılaştırılınca "Doğrulandı" açılır.',
    'Kıdem tazminatı 1475 s. Kanun m.14: https://www.mevzuat.gov.tr/mevzuatmetin/1.5.1475.pdf',
    'Kıdem tavanı 01.07–31.12.2026 73.729,87 ₺ (önceki dönem 64.948,77 ₺); Hazine ve Maliye Bakanlığı genelgesi, ikincil kaynak: https://www.serafettinkaya.av.tr/kidem-tazminati-tavani-temmuz-2026/ · https://www.uzmanhukukdanismanlik.com/kidem-tazminati-tavani/',
    'İhbar süreleri 4857 s. İş Kanunu m.17, yıllık izin süreleri m.53, izin ücreti m.59: https://www.mevzuat.gov.tr/mevzuatmetin/1.5.4857.pdf',
    'ÇSGB İş Kanunu sıkça sorulan sorular: https://www.csgb.gov.tr/sikca-sorulan-sorular/calisma-genel-mudurlugu/%C4%B1s-kanunu/',
    'Varsayım: kullanılmamış izin = son hizmet yılının hakkının tamamı (çarpan 1); yaş kuralı (18 altı / 50 üstü en az 20 gün) uygulanmaz.',
  ].join('\n'),
};

// ---- Deterministik üreteç (mulberry32) ----
type Rand = () => number;
function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r: Rand, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
function shuffle<T>(r: Rand, xs: T[]): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [xs[i], xs[j]] = [xs[j]!, xs[i]!];
  }
  return xs;
}
function uuid(r: Rand): string {
  const b = Array.from({ length: 16 }, () => Math.floor(r() * 256));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function dateBetween(r: Rand, from: string, to: string): string {
  const a = Date.parse(`${from}T00:00:00Z`) / 86_400_000;
  const b = Date.parse(`${to}T00:00:00Z`) / 86_400_000;
  return new Date(int(r, a, b) * 86_400_000).toISOString().slice(0, 10);
}

// ---- Gömülü sözlükler ----
const FEMALE = ['Ayşe', 'Fatma', 'Elif', 'Zeynep', 'Merve', 'Esra', 'Büşra', 'Selin', 'Derya', 'Gamze', 'Pınar', 'Burcu', 'Seda', 'Ceren', 'Dilara', 'Gülşen', 'Hülya', 'İpek', 'Kübra', 'Melek', 'Nazlı', 'Özlem', 'Sevgi', 'Tuğba', 'Yasemin', 'Aslı', 'Bahar', 'Cansu', 'Ebru', 'Nihan'] as const;
const MALE = ['Mehmet', 'Mustafa', 'Ahmet', 'Ali', 'Hasan', 'Hüseyin', 'İbrahim', 'Emre', 'Burak', 'Can', 'Cem', 'Deniz', 'Erdem', 'Furkan', 'Gökhan', 'Halil', 'Kemal', 'Murat', 'Onur', 'Serkan', 'Tolga', 'Uğur', 'Volkan', 'Yusuf', 'Barış', 'Kaan', 'Oğuz', 'Selçuk', 'Tarık', 'Ömer'] as const;
const LAST = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Yıldız', 'Yıldırım', 'Öztürk', 'Aydın', 'Özdemir', 'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Çetin', 'Kara', 'Koç', 'Kurt', 'Özkan', 'Şimşek', 'Polat', 'Korkmaz', 'Çakır', 'Erdoğan', 'Güneş', 'Aksoy', 'Acar', 'Tekin', 'Bulut', 'Güler', 'Karaca', 'Ünal', 'Türk', 'Avcı', 'Bozkurt', 'Taş', 'Yalçın', 'Sezer', 'Kaplan', 'Özer', 'Coşkun', 'Duman', 'Işık', 'Keskin', 'Mutlu', 'Tunç', 'Eren', 'Sönmez', 'Uçar', 'Bayrak'] as const;

interface UnitDef { name: string; description: string }
interface DeptDef { name: string; description: string; accent: string; units: UnitDef[]; titles: string[] }

const DEPTS: DeptDef[] = [
  {
    name: 'Bilgi Teknolojileri', accent: '#2f6fb0',
    description: 'Hastane bilgi sistemlerinin, ağ ve sunucu altyapısının kesintisiz çalışmasını sağlar. Yeni yazılım ihtiyaçlarını geliştirir, kullanıcı destek taleplerini karşılar.',
    titles: ['Sistem Uzmanı', 'Yazılım Geliştirici', 'Ağ Uzmanı', 'Destek Uzmanı', 'Veri Analisti'],
    units: [
      { name: 'Altyapı ve Sistemler', description: 'Sunucu, ağ ve yedekleme altyapısını işletir.' },
      { name: 'Uygulama Geliştirme', description: 'Hastane bilgi sistemi ve iç uygulamaları geliştirir ve bakımını yapar.' },
      { name: 'Kullanıcı Destek', description: 'Çalışanlardan gelen bilgisayar ve yazılım taleplerini çözer.' },
      { name: 'Bilgi Güvenliği', description: 'Erişim yetkilerini, güvenlik izlemeyi ve KVKK teknik önlemlerini yürütür.' },
    ],
  },
  {
    name: 'İnsan Kaynakları', accent: '#8a5a9e',
    description: 'Personelin işe alımından ayrılışına kadar tüm özlük süreçlerini yönetir. Eğitim planlarını ve performans değerlendirme döngüsünü yürütür.',
    titles: ['İK Uzmanı', 'Bordro Uzmanı', 'İşe Alım Uzmanı', 'Eğitim Uzmanı', 'Özlük Sorumlusu'],
    units: [
      { name: 'Özlük ve Bordro', description: 'Personel dosyalarını tutar, aylık bordroyu ve SGK bildirimlerini hazırlar.' },
      { name: 'İşe Alım ve Eğitim', description: 'Açık kadroları doldurur, oryantasyon ve mesleki eğitimleri planlar.' },
    ],
  },
  {
    name: 'Finans', accent: '#2e8b6a',
    description: 'Grubun muhasebe kayıtlarını, bütçesini ve nakit akışını yönetir. Hastaneler bazında maliyet raporlarını üretir.',
    titles: ['Muhasebe Uzmanı', 'Mali Analist', 'Bütçe Uzmanı', 'Tahsilat Uzmanı', 'Finans Asistanı'],
    units: [
      { name: 'Muhasebe', description: 'Genel muhasebe kayıtlarını ve vergi beyanlarını hazırlar.' },
      { name: 'Bütçe ve Raporlama', description: 'Yıllık bütçeyi hazırlar, gerçekleşenleri izler ve yönetim raporlarını sunar.' },
      { name: 'Tahsilat', description: 'Kurum alacaklarını takip eder ve tahsilat süreçlerini yürütür.' },
    ],
  },
  {
    name: 'Satın Alma', accent: '#c07a2c',
    description: 'Hastanelerin tıbbi ve genel malzeme ihtiyaçlarını en uygun fiyat ve kalitede tedarik eder. Tedarikçi seçimini ve sözleşme takibini yürütür.',
    titles: ['Satın Alma Uzmanı', 'Tedarik Planlama Uzmanı', 'Sözleşme Uzmanı', 'Depo Sorumlusu', 'Satın Alma Asistanı'],
    units: [
      { name: 'Tıbbi Malzeme Alımı', description: 'İlaç, sarf malzeme ve implant alımlarını tedarikçilerle yürütür.' },
      { name: 'Genel Alımlar', description: 'Ofis, temizlik, gıda ve hizmet alımlarını yönetir.' },
    ],
  },
  {
    name: 'Kalite', accent: '#3a9aa8',
    description: 'Hastanelerde kalite standartlarının uygulanmasını ve akreditasyon süreçlerini koordine eder. İç denetimler yapar ve iyileştirme çalışmalarını izler.',
    titles: ['Kalite Uzmanı', 'İç Denetçi', 'Hasta Güvenliği Uzmanı', 'Doküman Sorumlusu', 'Kalite Asistanı'],
    units: [
      { name: 'Akreditasyon', description: 'Ulusal ve uluslararası akreditasyon hazırlıklarını yürütür.' },
      { name: 'Hasta Güvenliği', description: 'Olay bildirimlerini inceler, risk analizi ve önleyici faaliyetleri izler.' },
      { name: 'Doküman Yönetimi', description: 'Prosedür, talimat ve formların güncel sürümlerini yönetir.' },
    ],
  },
  {
    name: 'Biyomedikal', accent: '#b8483f',
    description: 'Tıbbi cihazların kurulumunu, periyodik bakımını ve arıza onarımını yapar. Cihaz envanterini ve kalibrasyon kayıtlarını tutar.',
    titles: ['Biyomedikal Mühendisi', 'Biyomedikal Teknikeri', 'Kalibrasyon Uzmanı', 'Servis Teknisyeni', 'Cihaz Takip Uzmanı'],
    units: [
      { name: 'Cihaz Bakım ve Onarım', description: 'Ameliyathane, yoğun bakım ve görüntüleme cihazlarının bakım ve onarımını yapar.' },
      { name: 'Kalibrasyon ve Test', description: 'Cihazların ölçüm doğruluğunu periyodik olarak test eder ve belgelendirir.' },
      { name: 'Envanter ve Teknik Servis', description: 'Cihaz envanterini, garanti ve dış servis süreçlerini takip eder.' },
    ],
  },
  {
    name: 'Hasta Hizmetleri', accent: '#5a7d2a',
    description: 'Hastanın kabulden taburculuğa kadar karşılaştığı idari ve destek hizmetlerini yürütür. Randevu, hasta ilişkileri ve hemşirelik koordinasyonunu kapsar.',
    titles: ['Hasta Kabul Görevlisi', 'Randevu Uzmanı', 'Hasta Danışmanı', 'Sosyal Hizmet Uzmanı', 'Hemşire Koordinatörü'],
    units: [
      { name: 'Hasta Kabul ve Randevu', description: 'Poliklinik randevularını ve hasta kayıt işlemlerini yürütür.' },
      { name: 'Hasta İlişkileri', description: 'Hasta görüş, öneri ve şikayetlerini alır ve çözüme bağlar.' },
      { name: 'Sosyal Hizmet', description: 'Bakıma muhtaç hastalar için sosyal destek ve taburculuk planlaması yapar.' },
      { name: 'Hemşirelik Koordinasyonu', description: 'Servislerin hemşire planlamasını ve nöbet çizelgelerini düzenler.' },
    ],
  },
  {
    name: 'Kurumsal İletişim', accent: '#a04a7a',
    description: 'Kurumun iç ve dış iletişimini, marka dilini ve basın ilişkilerini yönetir. Web sitesi, sosyal medya ve etkinlik duyurularını hazırlar.',
    titles: ['İletişim Uzmanı', 'İçerik Editörü', 'Grafik Tasarımcı', 'Basın Danışmanı', 'Etkinlik Sorumlusu'],
    units: [
      { name: 'Dijital İletişim', description: 'Web sitesi, sosyal medya ve e-posta bültenlerinin içeriğini hazırlar.' },
      { name: 'Basın ve Halkla İlişkiler', description: 'Basın bildirimlerini, kurumsal etkinlikleri ve medya ilişkilerini yürütür.' },
    ],
  },
];

const HOSPITALS: Omit<Hospital, 'id'>[] = [
  { code: 'GM', name: 'Genel Müdürlük', isDistributor: true, sortOrder: 0 },
  { code: 'MRK', name: 'Merkez Hastanesi', isDistributor: false, sortOrder: 1 },
  { code: 'KZY', name: 'Kuzey Tıp Merkezi', isDistributor: false, sortOrder: 2 },
  { code: 'GNY', name: 'Güney Hastanesi', isDistributor: false, sortOrder: 3 },
];

interface Plan { hospitals: number; depts: { size: number; units: number }[]; leavers: number }
const PLANS: Record<'large' | 'small', Plan> = {
  // 206 kayıt = 200 aktif + 6 ayrılmış.
  large: { hospitals: 4, depts: [[40, 4], [15, 2], [23, 3], [16, 2], [19, 3], [29, 3], [51, 4], [13, 2]].map(([size, units]) => ({ size: size!, units: units! })), leavers: 6 },
  small: { hospitals: 1, depts: [{ size: 4, units: 1 }, { size: 4, units: 1 }], leavers: 0 },
};

/** TL → kuruş, 500 ₺ adımına yuvarlanmış. */
const tl = (v: number, step = 500) => Math.round(v / step) * step * 100;

/** Durum + ayrılış tarihleri (OrgState'te left_at alanı yok; yalnız DB satırında tutulur). */
function generate(size: 'large' | 'small'): { state: OrgState; leftAt: Map<string, string> } {
  const r = mulberry32(SEED + (size === 'small' ? 1 : 0));
  const plan = PLANS[size];

  const hospitals: Hospital[] = HOSPITALS.slice(0, plan.hospitals).map((h) => ({ ...h, id: uuid(r) }));
  const gm = hospitals[0]!;
  const departments: Department[] = [];
  const units: Unit[] = [];
  const people: Person[] = [];
  let seq = 100;

  type Role = 'deptHead' | 'unitHead' | 'lead' | 'staff';
  const roleOf = new Map<string, Role>();
  const level = new Map<string, number>();
  const unitHeads: string[] = [];
  const payrollW = () => (hospitals.length === 1 || r() < 0.4 ? gm : pick(r, hospitals.slice(1)));

  const newPerson = (departmentId: string, unitId: string | null, managerId: string | null, role: Role, titles: string[]): Person => {
    const female = r() < 0.5;
    const home = payrollW();
    const p: Person = {
      id: uuid(r),
      employeeNo: `S${String(++seq).padStart(6, '0')}`,
      firstName: pick(r, female ? FEMALE : MALE),
      lastName: pick(r, LAST),
      title: role === 'deptHead' ? 'Departman Müdürü' : role === 'unitHead' ? 'Birim Yöneticisi' : pick(r, titles),
      payType: 'net',
      payAmount: 0,
      sgkIncentive: r() < 0.25,
      specialCase: null,
      departmentId,
      unitId,
      managerId,
      payrollHospitalId: home.id,
      startDate: dateBetween(r, '2012-01-01', '2026-06-30'),
      hasPhoto: false,
      active: true,
      effort: [],
      rdBp: 0,
    };
    roleOf.set(p.id, role);
    people.push(p);
    return p;
  };

  plan.depts.forEach((dp, di) => {
    const def = DEPTS[di]!;
    const dept: Department = { id: uuid(r), name: def.name, description: def.description, accent: def.accent, headPersonId: null };
    departments.push(dept);
    const head = newPerson(dept.id, null, null, 'deptHead', def.titles);
    dept.headPersonId = head.id;
    level.set(head.id, 0);

    // Kalan kişiler birimlere dağılır; her birimde en az 2 kişi.
    const k = dp.units;
    const sizes = Array.from({ length: k }, () => 2);
    for (let left = dp.size - 1 - 2 * k; left > 0; left--) sizes[int(r, 0, k - 1)]!++;

    def.units.slice(0, k).forEach((ud, ui) => {
      const unit: Unit = { id: uuid(r), departmentId: dept.id, name: ud.name, description: ud.description, headPersonId: null };
      units.push(unit);
      const uh = newPerson(dept.id, unit.id, null, 'unitHead', def.titles);
      unit.headPersonId = uh.id;
      unitHeads.push(uh.id);
      level.set(uh.id, 1);
      const members: Person[] = [uh];
      for (let j = 1; j < sizes[ui]!; j++) {
        // İlk iki kişi doğrudan birim sorumlusuna bağlanır; sonrakiler en çok 3 seviye derinliğe dağılır.
        const mgrs = j <= 2 ? [uh] : members.filter((m) => level.get(m.id)! < 3);
        const mgr = pick(r, mgrs);
        const m = newPerson(dept.id, unit.id, mgr.id, 'staff', def.titles);
        level.set(m.id, level.get(mgr.id)! + 1);
        members.push(m);
      }
    });
  });

  // Yönetici olanlar (yaprak olmayan 2. seviye) takım lideri sayılır.
  const hasReports = new Set(people.map((p) => p.managerId).filter((x): x is string => x !== null));
  for (const p of people) {
    if (roleOf.get(p.id) === 'staff' && hasReports.has(p.id)) {
      p.title = 'Takım Lideri';
      roleOf.set(p.id, 'lead');
    }
  }

  // Matris yapı: birkaç yaprak kişi başka birimin sorumlusuna bağlanır.
  const leaves = people.filter((p) => roleOf.get(p.id) === 'staff' && !hasReports.has(p.id));
  const matrixCount = Math.min(size === 'large' ? 5 : 0, leaves.length);
  const shuffled = shuffle(r, [...leaves]);
  for (const p of shuffled.slice(0, matrixCount)) {
    const other = unitHeads.filter((id) => people.find((q) => q.id === id)!.unitId !== p.unitId);
    if (other.length) p.managerId = pick(r, other);
  }

  // Ayrılanlar: yaprak, matris dışı kişiler.
  for (const p of shuffled.slice(matrixCount, matrixCount + plan.leavers)) {
    p.active = false;
    p.startDate = dateBetween(r, '2012-01-01', '2024-12-31');
  }
  const leftAt = new Map<string, string>();
  for (const p of people) if (!p.active) leftAt.set(p.id, dateBetween(r, '2025-03-01', '2026-10-31'));

  // Ücret tipleri: kota (≈ %80 net, %8 sgdp, %7 gross, %5 direct), karıştırılmış.
  const n = people.length;
  const nSgdp = Math.round(n * 0.08), nGross = Math.round(n * 0.07), nDirect = Math.round(n * 0.05);
  const types: PayType[] = shuffle(r, [
    ...Array<PayType>(nSgdp).fill('sgdp'), ...Array<PayType>(nGross).fill('gross'),
    ...Array<PayType>(nDirect).fill('direct'), ...Array<PayType>(n - nSgdp - nGross - nDirect).fill('net'),
  ]);
  people.forEach((p, i) => {
    const role = roleOf.get(p.id)!;
    const net = role === 'deptHead' ? tl(150_000 + r() * 100_000) : role === 'unitHead' ? tl(90_000 + r() * 60_000)
      : role === 'lead' ? tl(55_000 + r() * 35_000) : tl(30_000 + r() * 30_000);
    p.payType = types[i]!;
    if (p.payType === 'gross') p.payAmount = tl(net / 100 * 1.42, 1000);
    else if (p.payType === 'direct') { p.payAmount = tl(net / 100 * 1.75, 1000); p.specialCase = 'Dış kaynak'; }
    else { p.payAmount = net; if (p.payType === 'sgdp') { p.specialCase = 'Emekli (SGDP)'; p.sgkIncentive = false; } }
    if (p.payType === 'direct') p.sgkIncentive = false;

    // Efor: departman sorumluları tüm hastanelere eşit, ~%40 kişi 2-3 hastaneye, diğerleri kadro hastanesine.
    if (hospitals.length === 1) p.effort = [{ hospitalId: p.payrollHospitalId, bp: 10000 }];
    else if (role === 'deptHead') p.effort = hospitals.map((h, j) => ({ hospitalId: h.id, bp: Math.floor(10000 / hospitals.length) + (j === 0 ? 10000 % hospitals.length : 0) }));
    else if (r() < 0.4) p.effort = splitEffort(r, p.payrollHospitalId, hospitals, r() < 0.7 ? 2 : 3);
    else p.effort = [{ hospitalId: p.payrollHospitalId, bp: 10000 }];
  });

  // Yarı zamanlı ve stajyer kişiler (spec §6 özel durum; sağlık verisi örneği kullanılmaz, KVKK m.6): net ya da brüt girilir,
  // özel durum etiketi taşır; kartta "maliyet yaklaşık". Rastgele sayı tüketmez (diğer tohum verisi değişmesin): uygun aktif çalışanlardan sabit adımla.
  const eligible = people.filter((p) => p.active && roleOf.get(p.id) === 'staff' && (p.payType === 'net' || p.payType === 'gross') && !p.specialCase);
  const nSpecial = Math.min(4, Math.ceil(eligible.length / 40));
  for (let j = 0; j < nSpecial; j++) {
    eligible[Math.floor((j * eligible.length) / nSpecial)]!.specialCase = j % 2 === 0 ? 'Yarı zamanlı' : 'Stajyer';
  }

  // ARGE payı (yalnız büyük tohum): departman sırasına göre her 5. aktif kişi, {2000, 4000, 5000} döngüsü. Rastgele sayı tüketmez.
  if (size === 'large') {
    const rdCycle = [2000, 4000, 5000];
    people.filter((p) => p.active).forEach((p, i) => { if (i % 5 === 4) p.rdBp = rdCycle[Math.floor(i / 5) % rdCycle.length]!; });
    // Kural A (2026-12-10): efor + ARGE = %100; ARGE'li kişinin eforu ARGE'den kalan paya ölçeklenir (migration 016 kuralı)
    const ord = new Map(hospitals.map((h, i) => [h.id, i]));
    for (const p of people) if (p.rdBp > 0) p.effort = scaleEffortForRd(p.effort, p.rdBp, (id) => ord.get(id) ?? hospitals.length);
  }

  const state: OrgState = { version: 1, rootName: 'Genel Müdürlük', hospitals, departments, units, people };
  const problems = validateState(state);
  if (problems.length) {
    throw new Error(`Tohum verisi geçersiz: ${problems.slice(0, 5).map((x) => `${x.path}:${x.error}`).join(', ')}`);
  }
  return { state, leftAt };
}

export function buildSeedState(size: 'large' | 'small'): OrgState {
  return generate(size).state;
}

/** Kadro hastanesi + (k-1) rastgele hastane; paylar 500 bp adımlı, her biri en az %10, toplam 10000. */
function splitEffort(r: Rand, home: string, hospitals: Hospital[], k: number): EffortShare[] {
  const others = shuffle(r, hospitals.filter((h) => h.id !== home)).slice(0, k - 1);
  const ids = [home, ...others.map((h) => h.id)];
  let remaining = 10000;
  return ids.map((hospitalId, i) => {
    if (i === ids.length - 1) return { hospitalId, bp: remaining };
    const maxPart = remaining - 1000 * (ids.length - 1 - i);
    const bp = 500 * int(r, 2, Math.floor(maxPart / 500));
    remaining -= bp;
    return { hospitalId, bp };
  });
}

/** CLI koruması: üretimde tohum hiçbir koşulda çalışmaz. */
export function assertSeedAllowedEnv(env: Config['env']): void {
  if (env === 'production') throw new Error('Üretimde tohum verisi çalıştırılamaz');
}

/**
 * force: canlı geliştirme veritabanında (org_sema) kişi varken silmeye açık izin (--force / ALLOW_SEED=1).
 * Bağlı veritabanı org_sema / org_sema_test / org_sema_e2e (uçtan uca testlerin kendi veritabanı) dışındaysa hiçbir şey
 * yazılmaz.
 */
export async function seed(db: Db, o: { size: 'large' | 'small'; payKey?: Buffer; force?: boolean }): Promise<void> {
  const name = (await db.query<{ n: string }>('select current_database() n')).rows[0]?.n ?? '';
  if (name !== 'org_sema' && name !== 'org_sema_test' && name !== 'org_sema_e2e') throw new Error(`Yanlış veritabanı: ${name}`);
  if (name === 'org_sema' && !o.force) {
    const n = Number((await db.query<{ n: string }>('select count(*) n from people')).rows[0]!.n);
    if (n > 0) throw new Error('Veritabanında kişi var; silmek için --force (ya da ALLOW_SEED=1) gerekli');
  }
  const key = o.payKey ?? loadConfig().payEncKey;
  const { state, leftAt } = generate(o.size); // doğrulanmadan hiçbir şey yazılmaz
  const params = payrollParamsSchema.parse(SEED_PARAMS_2026);
  const exitParams = exitParamsSchema.parse(SEED_EXIT_PARAMS_2026);

  await withTx(db, async (c) => {
    // Örgüt verisi (ve ona bağlı senaryo/önizlemeler) silinir; users/sessions/audit_log'a dokunulmaz.
    // Bütçe tabloları da gider (kalem, dağıtım, tasarruf, eşleme, sürüm, kur, önizleme): silinen hastanelere işaret eden
    // güncel sürüm anlık görüntüsü kalmasın. Firma eşanlamları ve bütçe ayarları (hastaneden bağımsız) kalır.
    // Kullanıcıların departman kapsam listeleri de gider (departmanlar silinir; silmedeki on delete cascade ile aynı sonuç).
    await c.query(`truncate table hospital_manual_split, leave_balances, user_departments, scenario_ops, scenarios, import_batches, efforts, people, units, departments, hospitals,
      budget_savings, budget_allocations, budget_items, budget_hospital_map, budget_fx_rates, budget_versions, budget_import_batches`);
    await c.query('set constraints all deferred');
    for (const h of state.hospitals) {
      await c.query('insert into hospitals(id, code, name, is_distributor, sort_order) values ($1,$2,$3,$4,$5)',
        [h.id, h.code, h.name, h.isDistributor, h.sortOrder]);
    }
    for (const d of state.departments) {
      await c.query('insert into departments(id, name, description, accent, head_person_id) values ($1,$2,$3,$4,$5)',
        [d.id, d.name, d.description, d.accent, d.headPersonId]);
    }
    for (const u of state.units) {
      await c.query('insert into units(id, department_id, name, description, head_person_id) values ($1,$2,$3,$4,$5)',
        [u.id, u.departmentId, u.name, u.description, u.headPersonId]);
    }
    for (const p of state.people) {
      await c.query(
        `insert into people(id, employee_no, first_name, last_name, title, pay_type, pay_amount_enc, sgk_incentive, special_case,
           department_id, unit_id, manager_id, payroll_hospital_id, start_date, has_photo, active, left_at, rd_bp)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [p.id, p.employeeNo, p.firstName, p.lastName, p.title, p.payType, encryptPay(key, p.payAmount), p.sgkIncentive, p.specialCase,
          p.departmentId, p.unitId, p.managerId, p.payrollHospitalId, p.startDate, p.hasPhoto, p.active, leftAt.get(p.id) ?? null, p.rdBp]);
      for (const e of p.effort) {
        await c.query('insert into efforts(person_id, hospital_id, bp) values ($1,$2,$3)', [p.id, e.hospitalId, e.bp]);
      }
    }
    await c.query(
      `insert into org_meta(id, version, root_name) values (1, $1, $2)
       on conflict (id) do update set version = excluded.version, root_name = excluded.root_name`,
      [state.version, state.rootName]);
    // Yönetici tarafından düzenlenmiş (updated_by dolu) satır ezilmez; yalnız tohumun yazdığı satır güncellenir
    // (ör. Task 5 yer tutucusu → Task 15a resmî değerleri).
    await c.query(
      `insert into payroll_params(year, params) values ($1, $2)
       on conflict (year) do update set params = excluded.params, updated_at = now() where payroll_params.updated_by is null`,
      [params.year, JSON.stringify(params)]);
    await c.query(
      `insert into exit_params(year, params) values ($1, $2)
       on conflict (year) do update set params = excluded.params, updated_at = now() where exit_params.updated_by is null`,
      [exitParams.year, JSON.stringify(exitParams)]);
  });
}

if (import.meta.main) {
  const size = process.argv.includes('--small') ? 'small' : 'large';
  const config = loadConfig();
  assertSeedAllowedEnv(config.env);
  assertOrgDb(config.databaseUrl);
  const db = createDb(config.databaseUrl, 2);
  try {
    await seed(db, { size, payKey: config.payEncKey, force: process.argv.includes('--force') || process.env.ALLOW_SEED === '1' });
    const q = async (sql: string) => Number((await db.query<{ n: string }>(sql)).rows[0]!.n);
    console.log(`tohum (${size}): ${await q('select count(*) n from hospitals')} hastane, ${await q('select count(*) n from departments')} departman, `
      + `${await q('select count(*) n from units')} birim, ${await q('select count(*) n from people')} kişi `
      + `(${await q('select count(*) n from people where active')} aktif), ${await q('select count(*) n from efforts')} efor satırı`);
  } finally {
    await db.end();
  }
}
