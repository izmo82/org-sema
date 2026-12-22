import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/tr.ts';
import { flowLabel, flowStep, isBusy, reportReady, runReport, type FlowState } from './reportFlow.ts';

const idle: FlowState = { phase: 'idle' };

describe('flowStep', () => {
  it('boşta → fotoğraf(i/n) → pdf → bitti', () => {
    let s = flowStep(idle, { type: 'start' });
    expect(s).toEqual({ phase: 'photos', done: 0, total: 0 });
    s = flowStep(s, { type: 'photos', done: 2, total: 5 });
    expect(s).toEqual({ phase: 'photos', done: 2, total: 5 });
    s = flowStep(s, { type: 'pdf' });
    expect(s).toEqual({ phase: 'pdf' });
    s = flowStep(s, { type: 'done', auditFailed: false });
    expect(s).toEqual({ phase: 'done', auditFailed: false });
    expect(isBusy(s)).toBe(false);
  });

  it('üretim hatası → hata; yeniden başlatılabilir', () => {
    const s = flowStep({ phase: 'pdf' }, { type: 'fail' });
    expect(s).toEqual({ phase: 'error' });
    expect(isBusy(s)).toBe(false);
    expect(flowStep(s, { type: 'start' }).phase).toBe('photos');
  });

  it('indirme tamam + denetim hatası → bitti ve uyarı', () => {
    expect(flowStep({ phase: 'pdf' }, { type: 'done', auditFailed: true })).toEqual({ phase: 'done', auditFailed: true });
  });

  it('üretim sürerken ikinci başlatma yok sayılır', () => {
    const busy: FlowState = { phase: 'photos', done: 1, total: 4 };
    expect(flowStep(busy, { type: 'start' })).toBe(busy);
    expect(flowStep({ phase: 'pdf' }, { type: 'start' })).toEqual({ phase: 'pdf' });
    expect(isBusy(busy)).toBe(true);
  });

  it('boştayken gelen geç ilerleme durumu değiştirmez', () => {
    expect(flowStep(idle, { type: 'photos', done: 1, total: 2 })).toBe(idle);
    expect(flowStep(idle, { type: 'pdf' })).toBe(idle);
  });
});

describe('flowLabel', () => {
  it('düğme metni ilerlemeyi söyler', () => {
    expect(flowLabel(idle)).toBe(t('exits.report.button'));
    expect(flowLabel({ phase: 'photos', done: 3, total: 7 })).toBe(t('exits.report.photos', { done: '3', total: '7' }));
    expect(t('exits.report.photos', { done: '3', total: '7' })).toBe('Fotoğraflar hazırlanıyor 3/7');
    expect(flowLabel({ phase: 'photos', done: 0, total: 0 })).toBe(t('exits.report.building'));
    expect(flowLabel({ phase: 'pdf' })).toBe(t('exits.report.building'));
    expect(flowLabel({ phase: 'error' })).toBe(t('exits.report.button'));
    expect(flowLabel({ phase: 'done', auditFailed: true })).toBe(t('exits.report.button'));
  });
});

describe('runReport', () => {
  const report = { rowCount: 4, groups: [{ people: [{ id: 'a', hasPhoto: true }, { id: 'b', hasPhoto: false }] }] };
  function deps(over: Partial<Parameters<typeof runReport>[0]> = {}) {
    const log: string[] = [];
    const events: unknown[] = [];
    const d: Parameters<typeof runReport>[0] = {
      build: () => { log.push('build'); return report as never; },
      fileName: () => 'cikis-plani-2026-12-22.pdf',
      loadPhotos: async (people, onProgress) => { log.push(`photos:${people.map((p) => p.id).join(',')}`); onProgress(1, 1); return new Map([['a', 'data:x']]); },
      render: async (_r, photos) => { log.push(`render:${photos.size}`); return new Blob(['%PDF']); },
      save: (_b, name) => { log.push(`save:${name}`); },
      audit: async (rows) => { log.push(`audit:${rows}`); },
      dispatch: (e) => events.push(e),
      ...over,
    };
    return { d, log, events };
  }

  it('sıra: model → fotoğraf → pdf → indir → denetim (rows = rowCount)', async () => {
    const { d, log, events } = deps();
    await runReport(d);
    expect(log).toEqual(['build', 'photos:a,b', 'render:1', 'save:cikis-plani-2026-12-22.pdf', 'audit:4']);
    expect(events).toEqual([{ type: 'start' }, { type: 'photos', done: 1, total: 1 }, { type: 'pdf' }, { type: 'done', auditFailed: false }]);
  });

  it('üretim hatasında indirme ve denetim yok, olay fail', async () => {
    const { d, log, events } = deps({ render: async () => { throw new Error('₺1.234,00 bozuk'); } });
    await runReport(d);
    expect(log).toEqual(['build', 'photos:a,b']);
    expect(events.at(-1)).toEqual({ type: 'fail' });
  });

  it('denetim hatası: PDF inmiş, olay done + auditFailed', async () => {
    const { d, log, events } = deps({ audit: async () => { throw new Error('403'); } });
    await runReport(d);
    expect(log).toContain('save:cikis-plani-2026-12-22.pdf');
    expect(events.at(-1)).toEqual({ type: 'done', auditFailed: true });
  });
});

describe('reportReady', () => {
  it('haklar ve bordro parametreleri yüklenirken hazır değil (rapor "yüklenemedi" demesin)', () => {
    expect(reportReady({ pay: false, payFailed: false, payrollPending: false })).toBe(false);
    expect(reportReady({ pay: true, payFailed: false, payrollPending: true })).toBe(false);
  });
  it('haklar hesaplandıysa ya da uçlar gerçekten hata verdiyse hazır', () => {
    expect(reportReady({ pay: true, payFailed: false, payrollPending: false })).toBe(true);
    expect(reportReady({ pay: false, payFailed: true, payrollPending: false })).toBe(true);
  });
});
