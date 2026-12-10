import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n/tr.ts';
import { Icon } from './Icon.tsx';
import {
  FULLSCREEN_KEY, OVERLAY_SELECTOR, WORK_SCREENS, escExitsFullscreen, isEditableTarget, isWorkScreen, readFullscreenPref, writeFullscreenPref,
  type EscSnapshot,
} from './fullscreenModel.ts';

describe('tam ekran: çalışma ekranları', () => {
  it('beş çalışma ekranı (sondaki / yok sayılır)', () => {
    expect(WORK_SCREENS).toEqual(['/sema', '/liste', '/hastane-ozeti', '/hastaneler', '/dagitim', '/butce']);
    for (const p of WORK_SCREENS) expect(isWorkScreen(p)).toBe(true);
    expect(isWorkScreen('/sema/')).toBe(true);
  });
  it('kapsam dışı ekranlar', () => {
    for (const p of ['/senaryolar', '/senaryolar/karsilastir', '/yonetim/parametreler', '/', '/giris', '/semalar']) {
      expect(isWorkScreen(p)).toBe(false);
    }
  });
});

describe('tam ekran: tercih', () => {
  it('yalnız "1" açık sayılır; hata ve depo yokluğu kapalı', () => {
    const store = (v: string | null) => ({ getItem: (k: string) => (k === FULLSCREEN_KEY ? v : null) });
    expect(FULLSCREEN_KEY).toBe('orgSema.tamEkran');
    expect(readFullscreenPref(store('1'))).toBe(true);
    for (const v of ['0', null, 'true']) expect(readFullscreenPref(store(v))).toBe(false);
    expect(readFullscreenPref({ getItem: () => { throw new Error('kapalı'); } })).toBe(false);
    expect(readFullscreenPref(null)).toBe(false);
  });
  it('yalnız açık/kapalı yazılır; yazma hatası dışarı çıkmaz', () => {
    const calls: [string, string][] = [];
    const s = { setItem: (k: string, v: string) => { calls.push([k, v]); } };
    writeFullscreenPref(s, true);
    writeFullscreenPref(s, false);
    expect(calls).toEqual([[FULLSCREEN_KEY, '1'], [FULLSCREEN_KEY, '0']]);
    expect(() => writeFullscreenPref({ setItem: () => { throw new Error('dolu'); } }, true)).not.toThrow();
    expect(() => writeFullscreenPref(null, true)).not.toThrow();
  });
});

describe('tam ekran: Esc', () => {
  const ok: EscSnapshot = { key: 'Escape', defaultPrevented: false, isComposing: false, editableTarget: false, overlayOpen: false };
  it('yalnız boşta bir Esc çıkarır', () => {
    expect(escExitsFullscreen(ok)).toBe(true);
    expect(escExitsFullscreen({ ...ok, key: 'Enter' })).toBe(false);
    expect(escExitsFullscreen({ ...ok, defaultPrevented: true })).toBe(false);
    expect(escExitsFullscreen({ ...ok, isComposing: true })).toBe(false);
    expect(escExitsFullscreen({ ...ok, editableTarget: true })).toBe(false);
    expect(escExitsFullscreen({ ...ok, overlayOpen: true })).toBe(false);
  });
  it('yazı alanları düzenlenebilir hedef sayılır', () => {
    const el = (match: boolean) => ({ closest: (sel: string) => (match && sel.includes('input') ? {} : null) }) as unknown as EventTarget;
    expect(isEditableTarget(el(true))).toBe(true);
    expect(isEditableTarget(el(false))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget({} as EventTarget)).toBe(false);
  });
  it('kaplama seçicisi her motorda geçerli öğeleri sayar', () => {
    expect(OVERLAY_SELECTOR).toBe('dialog[open], [role="dialog"], [role="tooltip"]');
  });
});

describe('tam ekran: metin ve simge', () => {
  it('sözlükten', () => {
    expect(t('fullscreen.enter')).toBe('Tam ekran');
    expect(t('fullscreen.exit')).toBe('Tam ekrandan çık');
  });
  it('giriş ve çıkış simgeleri çizgi dilinde ve birbirinden farklı', () => {
    const svg = (name: 'expand' | 'collapse') => renderToStaticMarkup(createElement(Icon, { name }));
    for (const n of ['expand', 'collapse'] as const) {
      expect(svg(n)).toContain('viewBox="0 0 20 20"');
      expect(svg(n)).toMatch(/<path/);
    }
    expect(svg('expand')).not.toBe(svg('collapse'));
    expect(svg('expand')).not.toBe(renderToStaticMarkup(createElement(Icon, { name: 'fit' })));
  });
});
