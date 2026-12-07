// "Kişiye git" araması (saf): Türkçe harfler katlanır (ş→s, ı/İ→i …), ad, soyad, görev ve sicilde arar.
import type { OrgState, Person } from '@os/domain';

/** Küçük harf (tr), aksan ve noktasız ı katlanır, boşluk sadeleşir: "IŞIK İlker" → "isik ilker". */
export function foldTr(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .replace(/\s+/g, ' ')
    .trim();
}

function haystack(p: Person): string {
  return foldTr(`${p.firstName} ${p.lastName} ${p.title} ${p.employeeNo}`);
}

/** Sorgu boşsa undefined (şemada soluklaştırma yok). */
export function personMatcher(query: string): ((p: Person) => boolean) | undefined {
  const q = foldTr(query);
  if (!q) return undefined;
  const words = q.split(' ');
  return (p) => {
    const h = haystack(p);
    return words.every((w) => h.includes(w));
  };
}

/** Etkin kişiler arasında arama; ad/soyad başı eşleşen önce, sonra adda geçen, sonra yalnız görev/sicilde geçen. */
export function searchPeople(s: OrgState, query: string, limit: number): Person[] {
  const match = personMatcher(query);
  if (!match) return [];
  const q = foldTr(query);
  const rank = (p: Person): number => {
    const name = foldTr(`${p.firstName} ${p.lastName}`);
    if (name.startsWith(q) || foldTr(p.lastName).startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    return 2;
  };
  return s.people
    .filter((p) => p.active && match(p))
    .map((p) => ({ p, r: rank(p) }))
    .sort((a, b) => a.r - b.r || a.p.lastName.localeCompare(b.p.lastName, 'tr') || a.p.firstName.localeCompare(b.p.firstName, 'tr'))
    .slice(0, limit)
    .map((x) => x.p);
}
