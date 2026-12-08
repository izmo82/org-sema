import { afterEach, describe, expect, it } from 'vitest';
import { createQuietFocus } from './quietFocus.ts';

// Sahte öğe: yalnız :focus-visible sorusu
const el = (visible: boolean) => ({ matches: (s: string) => s === ':focus-visible' && visible });

describe('sessiz odak (Task 17 fix round 1, R1): koddan taşınan odak bilgi kartını açmaz', () => {
  let target = new EventTarget();
  afterEach(() => { target = new EventTarget(); });

  it('başlangıçta kullanıcı odağı: focus-visible ise kart açılabilir', () => {
    const q = createQuietFocus(target);
    expect(q.opensCard(el(true))).toBe(true);
    expect(q.opensCard(el(false))).toBe(false);
  });

  it('koddan odak (iletişim kutusu kapanışı, showNode, görünür ataya düşüş) sessizdir: focus-visible olsa da kart açılmaz', () => {
    const q = createQuietFocus(target);
    q.quiet();
    expect(q.isQuiet()).toBe(true);
    expect(q.opensCard(el(true))).toBe(false);
  });

  it('kullanıcının bir sonraki tuşu (Tab, oklar) sessizliği kaldırır: kendi klavye hareketi kartı hemen açar', () => {
    const q = createQuietFocus(target);
    q.quiet();
    target.dispatchEvent(new Event('keydown'));
    expect(q.isQuiet()).toBe(false);
    expect(q.opensCard(el(true))).toBe(true);
  });

  it('işaretçi basışı (dokunma, tıklama) da sessizliği kaldırır', () => {
    const q = createQuietFocus(target);
    q.quiet();
    target.dispatchEvent(new Event('pointerdown'));
    expect(q.isQuiet()).toBe(false);
  });

  it('sessizlik kendiliğinden bitmez: kullanıcı bir şey yapana kadar sonraki kod odakları da sessiz', () => {
    const q = createQuietFocus(target);
    q.quiet();
    expect(q.opensCard(el(true))).toBe(false);
    expect(q.opensCard(el(true))).toBe(false);
    q.quiet();
    target.dispatchEvent(new Event('keydown'));
    expect(q.opensCard(el(true))).toBe(true);
  });
});
