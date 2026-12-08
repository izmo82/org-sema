import { describe, expect, it } from 'vitest';
import { createPanelFocus, type PanelFocusEnv } from './panelFocus.ts';

/** Sahte ortam: odak bir dize kimliği; panelin içi `in:` önekli. */
function env(overlay: boolean, start = 'opener') {
  const log: string[] = [];
  let active: string | null = start;
  const e: PanelFocusEnv<string> & { log: string[]; set(a: string | null): void; get(): string | null } = {
    isOverlay: () => overlay,
    activeElement: () => active,
    inPanel: (el) => el.startsWith('in:'),
    focusPanel: () => { active = 'in:first'; log.push('focusPanel'); },
    restore: (el) => { active = el; log.push(`restore:${el}`); },
    isConnected: (el) => el !== 'gone',
    log,
    set: (a) => { active = a; },
    get: () => active,
  };
  return e;
}

describe('panel odağı', () => {
  it('üstüne açılan panel (<1280): açılınca odak panele, kapanınca açan öğeye döner', () => {
    const e = env(true);
    const f = createPanelFocus(e);
    f.opened();
    expect(e.get()).toBe('in:first');
    f.closed();
    expect(e.get()).toBe('opener');
    expect(e.log).toEqual(['focusPanel', 'restore:opener']);
  });
  it('üstüne açılan panelde Esc kapatır (odak nerede olursa olsun)', () => {
    const e = env(true);
    const f = createPanelFocus(e);
    f.opened();
    e.set('elsewhere');
    expect(f.escape()).toBe(true);
  });
  it('iten panel (≥1280): odak yerinde kalır; Esc yalnız odak paneldeyken kapatır', () => {
    const e = env(false);
    const f = createPanelFocus(e);
    f.opened();
    expect(e.get()).toBe('opener');
    expect(f.escape()).toBe(false);
    e.set('in:button');
    expect(f.escape()).toBe(true);
  });
  it('iten panel: odak paneldeyken kapanırsa açan öğeye döner; değilse dokunulmaz', () => {
    const e = env(false);
    const f = createPanelFocus(e);
    f.opened();
    e.set('in:button');
    f.closed();
    expect(e.get()).toBe('opener');

    const e2 = env(false);
    const f2 = createPanelFocus(e2);
    f2.opened();
    e2.set('chart');
    f2.closed();
    expect(e2.get()).toBe('chart');
    expect(e2.log).toEqual([]);
  });
  it('açan öğe artık yoksa odak geri verilmez (sayfa gövdesine düşer)', () => {
    const e = env(true, 'gone');
    const f = createPanelFocus(e);
    f.opened();
    f.closed();
    expect(e.log).toEqual(['focusPanel']);
  });
  it('açan öğe panelin içindeyse (ör. yeniden açma) kaydedilmez', () => {
    const e = env(true, 'in:x');
    const f = createPanelFocus(e);
    f.opened();
    f.closed();
    expect(e.log).toEqual(['focusPanel']);
  });
});
