// Uygulamanın kendi ikon takımı: 20 px ızgara, 1,6 px çizgi, yuvarlak uç; pafta çizgisi diliyle aynı.
// Emoji ya da Unicode simge kullanılmaz.
import type { ReactNode } from 'react';

const paths = {
  // Şema: kök kutu, iki dal, iki alt kutu
  chart: (
    <>
      <rect x="7" y="2.5" width="6" height="4.5" rx="1" />
      <rect x="2.5" y="13" width="6" height="4.5" rx="1" />
      <rect x="11.5" y="13" width="6" height="4.5" rx="1" />
      <path d="M10 7v3M5.5 13v-3h9v3" />
    </>
  ),
  // Liste: satırlar ve sütun çizgisi
  list: (
    <>
      <path d="M3 4.5h14M3 10h14M3 15.5h14" />
      <path d="M7.5 2.5v15" />
    </>
  ),
  // Hastane: bina, artı işareti, kapı
  hospital: (
    <>
      <path d="M3.5 17.5V5.5h13v12" />
      <path d="M2 17.5h16" />
      <path d="M10 7.5v4M8 9.5h4" />
      <path d="M8.5 17.5v-3h3v3" />
    </>
  ),
  // Matris: 3×3 ızgara (hastane özeti)
  matrix: (
    <>
      <rect x="3" y="3" width="14" height="14" rx="1.5" />
      <path d="M7.67 3v14M12.33 3v14M3 7.67h14M3 12.33h14" />
    </>
  ),
  // Dağıtım: bir kaynaktan üç hedefe
  distribute: (
    <>
      <circle cx="4.5" cy="10" r="2" />
      <path d="M6.5 10h3.5M10 10l5.5-5.5M10 10h5.5M10 10l5.5 5.5" />
      <path d="M13.5 4.5h2v2M15.5 13.5v2h-2" />
    </>
  ),
  // Bütçe: banknot (dikdörtgen, ortada sikke, iki yanda işaret)
  budget: (
    <>
      <rect x="2.5" y="5.5" width="15" height="9" rx="1.5" />
      <circle cx="10" cy="10" r="2.2" />
      <path d="M5.5 8.2v3.6M14.5 8.2v3.6" />
    </>
  ),
  // Senaryolar: üst üste paftalar
  scenarios: (
    <>
      <path d="M6 5.5V3h11v10.5h-2.5" />
      <rect x="3" y="6.5" width="11" height="10.5" rx="1" />
      <path d="M6 10.5h5M6 13.5h3" />
    </>
  ),
  // Karşılaştır: iki sütun, ortada ayrım
  compare: (
    <>
      <rect x="2.5" y="3.5" width="6" height="13" rx="1" />
      <rect x="11.5" y="3.5" width="6" height="13" rx="1" />
      <path d="M10 2v16" />
    </>
  ),
  // Kullanıcılar: iki kimlik kartı (insan figürü yok)
  users: (
    <>
      <rect x="2.5" y="4.5" width="10" height="7" rx="1" />
      <path d="M7.5 14.5h10v-7h-2.5" />
      <path d="M5 8h5M5 10h3" />
    </>
  ),
  // Parametreler: sürgüler
  sliders: (
    <>
      <path d="M3 5h14M3 10h14M3 15h14" />
      <circle cx="7" cy="5" r="1.8" />
      <circle cx="13" cy="10" r="1.8" />
      <circle cx="9" cy="15" r="1.8" />
    </>
  ),
  // Çıkış hakları parametreleri: terazi (2026-12-15)
  scales: (
    <>
      <path d="M10 3v13.5M6 16.5h8M4 6h12" />
      <path d="M4 6l-2.5 5h5zM16 6l-2.5 5h5z" />
    </>
  ),
  // İzinler: takvim
  calendar: (
    <>
      <rect x="3.5" y="4.5" width="13" height="12" rx="1.5" />
      <path d="M3.5 8.5h13M7 3v3M13 3v3M7 12h2M11 12h2" />
    </>
  ),
  // İçe aktar: tepsiye inen ok
  import: (
    <>
      <path d="M10 2.5v9M6.5 8l3.5 3.5L13.5 8" />
      <path d="M3 12.5v4h14v-4" />
    </>
  ),
  // Denetim: kayıt defteri
  audit: (
    <>
      <rect x="4" y="2.5" width="12" height="15" rx="1" />
      <path d="M7 6.5h6M7 9.5h6M7 12.5h3.5" />
    </>
  ),
  // Çıkışlar: kişi + dışarı ok
  exits: (
    <>
      <circle cx="7" cy="6" r="2.5" />
      <path d="M2.5 16.5c0-3 2-5 4.5-5s4.5 2 4.5 5" />
      <path d="M13 10.5h5M16 8.5l2 2-2 2" />
    </>
  ),
  logout: (
    <>
      <path d="M8 3.5H4v13h4" />
      <path d="M8.5 10h9M14.5 6.5L18 10l-3.5 3.5" />
    </>
  ),
  close: <path d="M5 5l10 10M15 5L5 15" />,
  alert: (
    <>
      <path d="M10 2.8l8 14H2z" />
      <path d="M10 8v4M10 14.2v.3" />
    </>
  ),
  check: <path d="M4 10.5l4 4 8-9" />,
  info: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9v5M10 6.2v.3" />
    </>
  ),
  arrowLeft: <path d="M16 10H4M8.5 5.5L4 10l4.5 4.5" />,
  arrowRight: <path d="M4 10h12M11.5 5.5L16 10l-4.5 4.5" />,
  chevronDown: <path d="M5.5 8l4.5 4.5L14.5 8" />,
  // Sıralama: sırasız (iki ok), artan (yukarı), azalan (aşağı)
  sort: <path d="M7 8l3-3.5L13 8M7 12l3 3.5 3-3.5" />,
  swap: <path d="M4 7h11.5M12.5 4l3 3-3 3M16 13H4.5M7.5 10l-3 3 3 3" />,
  sortAsc: <path d="M10 15.5v-11M6 8l4-3.5L14 8" />,
  sortDesc: <path d="M10 4.5v11M6 12l4 3.5 4-3.5" />,
  // Şema denetimleri
  search: (
    <>
      <circle cx="8.5" cy="8.5" r="5" />
      <path d="M12.3 12.3L17 17" />
    </>
  ),
  plus: <path d="M10 4v12M4 10h12" />,
  minus: <path d="M4 10h12" />,
  // Ekrana sığdır: dört köşe işareti
  fit: <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />,
  // Tam ekran: köşelerden dışa açılan oklar; çıkış: köşelere içe dönen oklar
  expand: <path d="M3.5 8V3.5H8M3.5 3.5l4.5 4.5M16.5 8V3.5H12M16.5 3.5L12 8M3.5 12v4.5H8M3.5 16.5L8 12M16.5 12v4.5H12M16.5 16.5L12 12" />,
  collapse: <path d="M8 3.5V8H3.5M8 8L3.5 3.5M12 3.5V8h4.5M12 8l4.5-4.5M8 16.5V12H3.5M8 12l-4.5 4.5M12 16.5V12h4.5M12 12l4.5 4.5" />,
  // Sürükleme tutamağı: iki sütun üç nokta
  grip: (
    <>
      <circle cx="7.5" cy="5" r="0.9" /><circle cx="12.5" cy="5" r="0.9" />
      <circle cx="7.5" cy="10" r="0.9" /><circle cx="12.5" cy="10" r="0.9" />
      <circle cx="7.5" cy="15" r="0.9" /><circle cx="12.5" cy="15" r="0.9" />
    </>
  ),
  // Değişiklikler (senaryo işlem geçmişi): geriye dönen ok + saat kolları; "Liste" girişinin satır simgesinden ayrı
  history: (
    <>
      <path d="M4.1 7.3A6.5 6.5 0 1 1 3.5 10" />
      <path d="M3.6 4.2l.5 3.1 3.1-.5" />
      <path d="M10 6.5V10l2.5 1.5" />
    </>
  ),
  // Değişiklik listesi: geri al
  undo: <path d="M7.5 5L4 8.5 7.5 12M4.5 8.5h7a4 4 0 0 1 0 8H9" />,
  // Yenile: neredeyse tam daire, ucunda ok
  refresh: (
    <>
      <path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9" />
      <path d="M14.2 2.8v3.5h-3.5" />
    </>
  ),
  // Artış / azalış okları (renk yanında yön)
  arrowUp: <path d="M10 15.5v-11M5.5 9L10 4.5 14.5 9" />,
  external: <path d="M11.5 4h4.5v4.5M16 4l-7 7M14 11.5V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3.5" />,
  arrowDown: <path d="M10 4.5v11M5.5 11l4.5 4.5 4.5-4.5" />,
  // Mini harita: çerçeve içinde küçük çerçeve
  minimap: (
    <>
      <rect x="2.5" y="4" width="15" height="12" rx="1" />
      <rect x="9.5" y="9.5" width="5.5" height="4" />
    </>
  ),
  // Filtre: daralan üç çizgi (huni değil; ince çizim dili)
  filter: <path d="M3.5 5.5h13M6 10h8M8.5 14.5h3" />,
  // Satır işlemleri (menü): yatay üç nokta
  more: (
    <>
      <circle cx="4.5" cy="10" r="1.1" /><circle cx="10" cy="10" r="1.1" /><circle cx="15.5" cy="10" r="1.1" />
    </>
  ),
  // Başka hastaneye taşı: kutudan dışarı ok
  moveTo: (
    <>
      <path d="M11 4.5H4.5v11H11" />
      <path d="M8.5 10h9M14.5 7l3 3-3 3" />
    </>
  ),
  // Dışa aktar (indir): aşağı ok + taban
  download: <path d="M10 3.5v9M6 8.5l4 4 4-4M4 16.5h12" />,
  // Ayarlar: iki anahtar (biri açık, biri kapalı)
  settings: (
    <>
      <rect x="2.5" y="3.5" width="15" height="5" rx="2.5" />
      <rect x="2.5" y="11.5" width="15" height="5" rx="2.5" />
      <circle cx="13.5" cy="6" r="1.2" />
      <circle cx="6.5" cy="14" r="1.2" />
    </>
  ),
  // Yedekleme: veritabanı silindiri
  backup: (
    <>
      <ellipse cx="10" cy="4.5" rx="6" ry="2" />
      <path d="M4 4.5v11c0 1.1 2.7 2 6 2s6-.9 6-2v-11" />
      <path d="M4 10c0 1.1 2.7 2 6 2s6-.9 6-2" />
    </>
  ),
  // Sil: çöp kutusu
  trash: (
    <>
      <path d="M3.5 5.5h13M8 5.5V3.5h4v2" />
      <path d="M5 5.5l.8 11h8.4l.8-11" />
      <path d="M8.5 8.5v5M11.5 8.5v5" />
    </>
  ),
  // Düzenle: kalem
  edit: (
    <>
      <path d="M12.5 4.5l3 3L7 16H4v-3l8.5-8.5z" />
      <path d="M10.5 6.5l3 3" />
    </>
  ),
  // Yükle: yukarı ok + taban
  upload: <path d="M10 13V4M6 8l4-4 4 4M4 16.5h12" />,
  // Dosya (Excel): köşesi kıvrık sayfa + satır çizgileri
  file: (
    <>
      <path d="M5 2.5h6.5L15 6v11.5H5z" />
      <path d="M11.5 2.5V6H15M7.5 10h5M7.5 13h5" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

/** Senaryonun "Değişiklikler (n)" denetimi: her yerde bu simge (telefonda simge + sayı olarak tek başına görünür). */
export const CHANGES_ICON = 'history' satisfies IconName;

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
