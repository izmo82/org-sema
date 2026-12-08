import { describe, expect, it } from 'vitest';
import { raise, topDialog } from './Toast.tsx';

// Task 17 fix round 3 Z12: yeni bildirimde yığın yeniden gösterilirken (hidePopover + showPopover) yığının içindeki odak
// kaybolmamalı. Sahte: gizleme odağı <body>'ye düşüren bir motoru taklit eder.
function fakes() {
  const doc: { activeElement: unknown } = { activeElement: null };
  const body = { focus() { doc.activeElement = body; } };
  let focusCalls = 0;
  const close = { focus() { focusCalls += 1; doc.activeElement = close; } };
  const outside = { focus() { focusCalls += 1; doc.activeElement = outside; } };
  let open = true;
  const layer = {
    isConnected: true,
    showPopover() { open = true; },
    hidePopover() { open = false; if (doc.activeElement === close) doc.activeElement = body; },
    matches: (s: string) => s === ':popover-open' && open,
    contains: (x: unknown) => x === close,
  };
  return { doc, body, close, outside, layer, calls: () => focusCalls };
}
const asEl = (x: unknown) => x as HTMLElement;
const asDoc = (x: unknown) => x as Pick<Document, 'activeElement'>;

describe('bildirim yığını en üste alınırken odak (Z12)', () => {
  it('odak yığındaki × düğmesindeyse yerinde kalır', () => {
    const f = fakes();
    f.doc.activeElement = f.close;
    raise(asEl(f.layer), asDoc(f.doc));
    expect(f.doc.activeElement).toBe(f.close);
    expect(f.layer.matches(':popover-open')).toBe(true);
  });
  it('odak yığının dışındaysa dokunulmaz', () => {
    const f = fakes();
    f.doc.activeElement = f.outside;
    raise(asEl(f.layer), asDoc(f.doc));
    expect(f.doc.activeElement).toBe(f.outside);
    expect(f.calls()).toBe(0);
  });
  it('kopuk yığın (sökülmüş kutunun içinde) gösterilmeye çalışılmaz', () => {
    const f = fakes();
    f.layer.hidePopover();
    f.layer.isConnected = false;
    f.layer.showPopover = () => { throw new Error('Invalid on disconnected popover elements.'); };
    expect(() => raise(asEl(f.layer), asDoc(f.doc))).not.toThrow();
  });
  it('kapalı yığın gösterilir, odak taşınmaz', () => {
    const f = fakes();
    f.layer.hidePopover();
    f.doc.activeElement = f.body;
    raise(asEl(f.layer), asDoc(f.doc));
    expect(f.layer.matches(':popover-open')).toBe(true);
    expect(f.doc.activeElement).toBe(f.body);
  });
});

// Task 17 fix round 3 N1: yığın en üstteki açık kalıcı kutunun içine taşınır; liste DOM'dan kurulur.
const dlg = (open = true, isConnected = true) => ({ open, isConnected }) as unknown as HTMLDialogElement;
const set = (d: HTMLDialogElement, k: 'open' | 'isConnected', v: boolean) => { (d as unknown as Record<string, boolean>)[k] = v; };

describe('bildirim yığınının kutusu (N1)', () => {
  it('açılan kutu en üste; ikinci kutu onun üstüne', () => {
    const a = dlg(), b = dlg();
    let r = topDialog([], { dialog: a, open: true });
    expect(r.host).toBe(a);
    r = topDialog(r.stack, { dialog: b, open: true });
    expect(r.stack).toEqual([a, b]);
    expect(r.host).toBe(b);
  });
  it('üstteki kapanınca alttakine, hepsi kapanınca sayfaya döner', () => {
    const a = dlg(), b = dlg();
    let r = topDialog([a, b]);
    set(b, 'open', false);
    r = topDialog(r.stack, { dialog: b, open: false });
    expect(r.host).toBe(a);
    set(a, 'open', false);
    r = topDialog(r.stack, { dialog: a, open: false });
    expect(r.host).toBeNull();
    expect(r.stack).toEqual([]);
  });
  it('açıkken sökülen kutu düşer', () => {
    const a = dlg();
    set(a, 'isConnected', false);
    expect(topDialog([a], { dialog: a, open: false }).host).toBeNull();
  });
  it('hâlâ açık ve bağlı kutu "kapandı" bildirimiyle düşmez (StrictMode çift etkisi)', () => {
    const a = dlg();
    const r = topDialog([a], { dialog: a, open: false });
    expect(r.host).toBe(a);
  });
  it('aynı kutu iki kez eklenmez; kapalı kutu "açıldı" bildirimiyle eklenmez', () => {
    const a = dlg(), c = dlg(false);
    expect(topDialog([a], { dialog: a, open: true }).stack).toEqual([a]);
    expect(topDialog([a], { dialog: c, open: true }).host).toBe(a);
  });
});
