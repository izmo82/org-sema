// Tarayıcı deposu politikası (CLAUDE.md: maaş/maliyet değeri localStorage/IndexedDB'ye yazılmaz). CI'daki semgrep
// kuralı `localstorage-erisimi` web/src'de her localStorage erişimini yakalar; izin verilen her erişim gerekçeli bir
// `nosemgrep: localstorage-erisimi` yorumu taşır. Bu test aynı şeyi semgrep'siz denetler (yerelde semgrep yok).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');
const SRC = join(ROOT, 'web/src');
const MARK = 'nosemgrep: localstorage-erisimi';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe('tarayıcı deposu politikası', () => {
  it('semgrep kuralı web/src içindeki her localStorage erişimini kapsar', () => {
    const yml = readFileSync(join(ROOT, '.semgrep.yml'), 'utf8');
    expect(yml).toMatch(/- id: localstorage-erisimi[\s\S]*?pattern: localStorage[\s\S]*?- web\/src/);
  });

  it('her localStorage erişimi gerekçeli istisna yorumu taşır', () => {
    const bare: string[] = [];
    for (const f of files(SRC)) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        const code = line.trim();
        if (code.startsWith('//') || code.startsWith('*')) return; // yorum satırı
        if (!/\blocalStorage\b/.test(code)) return;
        const marked = [line, lines[i - 1] ?? ''].some((l) => l.includes(MARK) && /—|--/.test(l.slice(l.indexOf(MARK))));
        if (!marked) bare.push(`${relative(ROOT, f)}:${i + 1}`);
      });
    }
    expect(bare).toEqual([]);
  });
});
