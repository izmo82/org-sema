// Tam ekran çalışma (docs/superpowers/specs/2026-12-09-tam-ekran-design.md): saf kurallar. Kabuk (Shell.tsx) durumu
// tutar ve çalışma ekranındayken `.shell[data-fullscreen="1"]` yazar; gizleme yalnız CSS'tir.

/** Tam ekranın sunulduğu ve uygulandığı ekranlar. */
export const WORK_SCREENS: readonly string[] = ['/sema', '/liste', '/hastane-ozeti', '/hastaneler', '/dagitim', '/butce'];

export function isWorkScreen(pathname: string): boolean {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return WORK_SCREENS.includes(p);
}

/** Tarayıcıda yalnız açık/kapalı tutulur ('1' / '0'); maaş ya da maliyet bilgisi değil. */
export const FULLSCREEN_KEY = 'orgSema.tamEkran';

export function readFullscreenPref(s: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return s?.getItem(FULLSCREEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeFullscreenPref(s: Pick<Storage, 'setItem'> | null, on: boolean): void {
  try {
    s?.setItem(FULLSCREEN_KEY, on ? '1' : '0');
  } catch {
    // depo kapalı ya da dolu: tercih bu oturumla sınırlı kalır
  }
}

export interface EscSnapshot {
  key: string;
  /** Esc'i başka bir öğe kullandı (menü, süzgeç paneli, yan panel, sürükleme iptali…) */
  defaultPrevented: boolean;
  isComposing: boolean;
  /** Odak bir yazı alanındaydı (yüzde taslağını geri alma, arama kutusu…) */
  editableTarget: boolean;
  /** Olay anında açık pencere ya da bilgi kartı vardı */
  overlayOpen: boolean;
}

export function escExitsFullscreen(e: EscSnapshot): boolean {
  return e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && !e.editableTarget && !e.overlayOpen;
}

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

export function isEditableTarget(el: EventTarget | null): boolean {
  const closest = (el as Partial<Element> | null)?.closest;
  if (typeof closest !== 'function') return false;
  return closest.call(el, EDITABLE) !== null;
}

/**
 * Esc'i kendisi kullanan, açıkken DOM'da duran öğeler. Menüler Esc'te zaten preventDefault çağırır; `:popover-open`
 * gibi her motorda bulunmayan seçici kullanılmaz (eski WebKit'te querySelector hata fırlatır).
 */
export const OVERLAY_SELECTOR = 'dialog[open], [role="dialog"], [role="tooltip"]';
