// Yazma denetimleri listesi (roles.spec.ts ve inventory.spec.ts ortak; Task 17 fix round 1 Z1): kullanıcı rolünde bu
// adlardan hiçbiri ekranda görünmemeli. Yeni bir yazma girişi eklenince buraya da eklenir; varsayılan `pnpm e2e`
// (roles.spec.ts) kullanıcıya sızan girişi yakalar.
//
// Final fix wave Z-C2: önceki liste yalnız `role=button` ve sabit adlara bakıyordu; satır/sütun düzenleme düğmeleri
// ("{ad}: düzenle", "{ad}: hastane işlemleri"…), "Yeni yıl", "İlk yılı ekle", "Hastaneyi düzenle…", dağıtıcı anahtarı
// (`role=switch`), senaryonun "Ücret artışı" kutusu (`role=textbox`) ve "Excel içe aktarma" bağlantıları kaçıyordu. Bu
// adlar artık yönetici denetimlerinin tr.ts anahtarlarından türetilir (metin değişirse liste de değişir); `{ad}` yer
// tutucusu herhangi bir ada uyar. Rol başına denetlenir: düğme ve menü öğesi, anahtar, metin kutusu, bağlantı.
import type { Page } from '@playwright/test';
import { tr, type TrKey } from '../../web/src/i18n/tr.ts';

export const WRITE = /^(Yeni senaryo|Kişi ekle|Birim ekle|Taşı…|Onayla|Arşivle|Düzenle|Hastane ekle|İşe giriş|Kaydet|Kullanıcı ekle|Dosya seç|Geri al.*|Başka hastaneye taşı…|Eforu düzenle…|Efor ve ARGE…|Fotoğraf.*|Ayrılış.*|Yeni kişi \(işe giriş\))$/;

const esc = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
/** tr.ts değeri → tam eşleşen düzenli ifade; `{ad}` yer tutucusu herhangi bir metne uyar. */
const fromKeys = (keys: readonly TrKey[]) =>
  new RegExp(`^(${keys.map((k) => esc(tr[k]).replace(/\\?\{\w+\\?\}/g, '.+')).join('|')})$`);

/** Yalnız yöneticide çizilen düğme ve menü öğeleri (WRITE'ın sabit adlarına ek olarak). */
export const ADMIN_BUTTON_KEYS = [
  'personEdit.rowEdit', 'entity.editDept', 'entity.editUnit', 'entity.editHospital',
  'distributor.columnActions', 'distributor.mark', 'distributor.unmark',
  'hospitals.rowActions', 'hospitals.groupActions', 'users.actionsFor',
  // ARGE payı Teknopark'ta (Task 2): sütun tutamacı, sütun menüsünde taşıma; satır menüsünde "Efor ve ARGE…" (Task 2b:
  // eski "Eforu düzenle…" + "ARGE süresi…" birleşti)
  'hospitals.colDrag', 'hospitals.colLeft', 'hospitals.colRight', 'hospitals.effortAction',
  // Task 3: Liste'de efor hücresi düğmesi; kişi penceresinde birleşik düzenleyici düğmesi
  'list.effortEdit', 'personEdit.effortAction',
  'params.newYear', 'params.firstYear', 'scenario.new', 'users.add',
] as const satisfies readonly TrKey[];
/** Yalnız yöneticide çizilen anahtarlar (role=switch). */
export const ADMIN_SWITCH_KEYS = ['allocation.distributorSwitch', 'settings.retention.switch', 'entity.rd'] as const satisfies readonly TrKey[];
/** Yalnız yöneticide çizilen metin kutuları: senaryonun ücret artışı (canlıdaki "Artışlı görünüm" kutusu hariç; aşağıda). */
export const ADMIN_TEXTBOX_KEYS = ['scenario.raise'] as const satisfies readonly TrKey[];
/** Yalnız yöneticide çizilen bağlantılar. */
export const ADMIN_LINK_KEYS = ['chart.emptyAction', 'hire.gap.import', 'nav.iceAktar', 'nav.kullanicilar', 'nav.denetim', 'nav.ayarlar'] as const satisfies readonly TrKey[];

const BUTTON = fromKeys(ADMIN_BUTTON_KEYS);
const SWITCH = fromKeys(ADMIN_SWITCH_KEYS);
const TEXTBOX = fromKeys(ADMIN_TEXTBOX_KEYS);
const LINK = fromKeys(ADMIN_LINK_KEYS);

/**
 * Ekranda görünen (boyutu olan, gizli olmayan) yazma denetimlerinin adları. Düğme ve menü öğesi WRITE ya da yönetici
 * anahtarlarıyla; anahtar, metin kutusu ve bağlantı kendi listeleriyle karşılaştırılır. "Artışlı görünüm" (her rolde,
 * yalnız görünüm, kaydedilmez) içindeki "Ücret artışı" kutusu yazma denetimi değildir.
 */
export async function visibleWriteControls(page: Page): Promise<string[]> {
  const shown = (sel: string, skip?: string) => page.locator(sel).evaluateAll((els, skip) => els
    .filter((e) => {
      // görsel anahtarda onay kutusu gizli olabilir: görünürlük etiketinden ölçülür
      const v = (e.getAttribute('role') === 'switch' && e.closest('label')) || e;
      const r = v.getBoundingClientRect(); const s = getComputedStyle(v);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !(skip && e.closest(skip));
    })
    .map((e) => {
      const lbl = e.getAttribute('aria-label') ?? (e.id ? document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.textContent : null) ?? e.closest('label')?.textContent ?? e.textContent ?? '';
      return lbl.replace(/\s+/g, ' ').trim();
    }), skip);
  const buttons = await shown('button, [role="button"], [role="menuitem"]');
  const switches = await shown('[role="switch"]');
  const boxes = await shown('input[type="text"], input:not([type]), [role="textbox"]', '.scenario-switch__live-raise');
  const links = await shown('a[href]');
  return [
    ...buttons.filter((n) => WRITE.test(n) || BUTTON.test(n)),
    ...switches.filter((n) => SWITCH.test(n)),
    ...boxes.filter((n) => TEXTBOX.test(n)),
    ...links.filter((n) => LINK.test(n)),
  ];
}
