// Sunucunun döndürebildiği her hata kodunun Türkçe iletisi var (Task 15a, karar 6: "her sunucu hatası Türkçe").
// Kaynak taranır: AppError(…, 'kod'), clientErrorCode() dönüşleri ve { error: 'kod' } gövdeleri; tr.ts'te err.<kod> yoksa test kırılır.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { hasKey } from '../i18n/tr.ts';

const SERVER = fileURLToPath(new URL('../../../server/src', import.meta.url));
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });
}

describe('sunucu hata kodları → Türkçe ileti', () => {
  it('her kodun tr.ts\'te err.<kod> karşılığı var', () => {
    const codes = new Set<string>();
    for (const f of files(SERVER)) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/AppError\(\s*\d{3}\s*,\s*'([a-zA-Z_]+)'/g)) codes.add(m[1]!);
      for (const m of src.matchAll(/case \d{3}: return '([a-zA-Z_]+)'/g)) codes.add(m[1]!);
      for (const m of src.matchAll(/default: return '([a-zA-Z_]+)'/g)) codes.add(m[1]!);
      // hata işleyicisinin doğrudan gönderdiği gövdeler: { error: 'validation' } vb. (excel hücre hataları '#N/A' değil)
      for (const m of src.matchAll(/error: '([a-zA-Z_]+)'/g)) codes.add(m[1]!);
    }
    expect(codes.size).toBeGreaterThan(20);
    for (const c of ['lastAdmin', 'duplicateEmail', 'yearMismatch', 'validation', 'forbidden', 'csrf', 'not_found']) expect(codes).toContain(c);
    const missing = [...codes].filter((c) => !hasKey(`err.${c}`)).sort();
    expect(missing).toEqual([]);
  });
});
