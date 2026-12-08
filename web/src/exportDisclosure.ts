// Dışa aktarma kapsamının ortak notu (personel listesi ve maliyet dağıtımı aynı şeyi söyler; Task 12 deseni).
// Dosyayı sunucu yazar: canlıda onaylanmış maliyetlerle (artış yok), taslak senaryoda canlı + işlemlerle, onaylanmış
// senaryoda güncel canlı durumla, senaryonun parametre yılı ve artışıyla (ekran da aynısını gösterir), arşivlenmişte hiç (409).
// Ekran dosyadan farklıysa (canlıda artışlı görünüm) ya da dışa aktarma kapalıysa not görünür; taslakta ve onaylıda
// yalnız açıklama (düğmenin açıklaması, title; onaylıda sayfa bildirimi anlamı taşır).
export type ExportSide = 'none' | 'draft' | 'approved' | 'archived';
export type DisclosureNote = 'list.exportScenario' | 'list.exportApproved' | 'list.exportNoRaise' | 'list.exportArchived';

export interface ExportDisclosure {
  /** Kapsam notları (tr.ts anahtarları), sırayla. */
  notes: DisclosureNote[];
  /** Canlıda artışlı görünüm: ekrandaki tutarlar dosyadakinden farklı (etiket, görünür not, bildirim eki). */
  raiseDiffers: boolean;
  /** Arşivlenmiş senaryo: dışa aktarma kapalı (aria-disabled, neden görünür). */
  disabled: boolean;
}

export function exportDisclosure(o: { liveRaise: boolean; scenario: ExportSide }): ExportDisclosure {
  switch (o.scenario) {
    case 'archived': return { notes: ['list.exportArchived'], raiseDiffers: false, disabled: true };
    case 'approved': return { notes: ['list.exportApproved'], raiseDiffers: false, disabled: false };
    case 'draft': return { notes: ['list.exportScenario'], raiseDiffers: false, disabled: false };
    default: return o.liveRaise
      ? { notes: ['list.exportNoRaise'], raiseDiffers: true, disabled: false }
      : { notes: [], raiseDiffers: false, disabled: false };
  }
}

/**
 * Not ekranda görünür mü (değilse yalnız düğmenin ekran okuyucu açıklaması). Yalnız dosya ekrandan farklıysa ya da
 * dışa aktarma kapalıysa. Onaylanmış senaryoda dosya ekranla aynıdır; anlamı sayfa bildirimi taşır (fix 2: önceden
 * onaylıda not zorla görünüyordu, bildirim + antet ipucu + not aynı şeyi üç kez söylüyordu).
 */
export function exportNoteVisible(o: { differs: boolean; disabled: boolean }): boolean {
  return o.differs || o.disabled;
}
