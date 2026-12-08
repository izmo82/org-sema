import { describe, expect, it } from 'vitest';
import { exportDisclosure, exportNoteVisible } from './exportDisclosure.ts';

describe('exportDisclosure: liste ve dağıtım dışa aktarmasının ortak kapsam notu (Task 14 fix 1)', () => {
  it('canlı: not yok', () => {
    expect(exportDisclosure({ liveRaise: false, scenario: 'none' })).toEqual({ notes: [], raiseDiffers: false, disabled: false });
  });
  it('canlı artışlı görünüm: dosya artışsız, ekrandan farklı', () => {
    expect(exportDisclosure({ liveRaise: true, scenario: 'none' })).toEqual({ notes: ['list.exportNoRaise'], raiseDiffers: true, disabled: false });
  });
  it('taslak senaryo: dosya senaryonun görünümü; artış anahtarı yok sayılır', () => {
    expect(exportDisclosure({ liveRaise: true, scenario: 'draft' })).toEqual({ notes: ['list.exportScenario'], raiseDiffers: false, disabled: false });
  });
  it('onaylanmış senaryo: ekran ve dosya güncel canlı veri (işlemler canlıda)', () => {
    expect(exportDisclosure({ liveRaise: true, scenario: 'approved' })).toEqual({ notes: ['list.exportApproved'], raiseDiffers: false, disabled: false });
  });
  it('arşivlenmiş senaryo: dışa aktarma kapalı', () => {
    expect(exportDisclosure({ liveRaise: false, scenario: 'archived' })).toEqual({ notes: ['list.exportArchived'], raiseDiffers: false, disabled: true });
  });
  it('not görünür: ekran dosyadan farklıysa, dışa aktarma kapalıysa ya da senaryo onaylanmışsa; taslakta yalnız açıklama', () => {
    expect(exportNoteVisible({ differs: false, disabled: false, scenario: 'none' })).toBe(false);
    expect(exportNoteVisible({ differs: false, disabled: false, scenario: 'draft' })).toBe(false);
    expect(exportNoteVisible({ differs: true, disabled: false, scenario: 'none' })).toBe(true);
    expect(exportNoteVisible({ differs: false, disabled: true, scenario: 'archived' })).toBe(true);
    expect(exportNoteVisible({ differs: false, disabled: false, scenario: 'approved' })).toBe(true);
  });
});
