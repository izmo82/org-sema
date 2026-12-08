// Yan panelin odak davranışı (saf; DOM ortamı dışarıdan verilir, testte sahtesi kullanılır).
// <1280 px'te panel içeriğin üstüne açılır: açılınca odak panele geçer, Esc kapatır, kapanınca odak açan öğeye döner.
// ≥1280 px'te içeriği iter: odak yerinde kalır; Esc yalnız odak paneldeyken kapatır; odak paneldeyken kapanırsa geri döner.

export interface PanelFocusEnv<E> {
  /** Panel şu an içeriğin üstüne mi açık (dar ekran)? */
  isOverlay(): boolean;
  activeElement(): E | null;
  inPanel(el: E): boolean;
  /** Paneldeki ilk odaklanabilir öğeye (yoksa panelin kendisine) odaklan. */
  focusPanel(): void;
  restore(el: E): void;
  isConnected(el: E): boolean;
}

export interface PanelFocus {
  opened(): void;
  /** Esc basıldı: panel kapanmalı mı? */
  escape(): boolean;
  closed(): void;
}

export function createPanelFocus<E>(env: PanelFocusEnv<E>): PanelFocus {
  let opener: E | null = null;
  let overlayAtOpen = false;
  return {
    opened() {
      const a = env.activeElement();
      opener = a !== null && !env.inPanel(a) ? a : null;
      overlayAtOpen = env.isOverlay();
      if (overlayAtOpen) env.focusPanel();
    },
    escape() {
      if (env.isOverlay()) return true;
      const a = env.activeElement();
      return a !== null && env.inPanel(a);
    },
    closed() {
      const a = env.activeElement();
      const focusInside = a !== null && env.inPanel(a);
      if ((overlayAtOpen || env.isOverlay() || focusInside) && opener !== null && env.isConnected(opener)) env.restore(opener);
      opener = null;
    },
  };
}
