// Kişi rozeti: fotoğraf yok, baş harfler. Renk departman aksanından (verilirse) ya da nötr.
// Fotoğraf desteği (Task 7 uçları) şema ekranında eklenir; örnek veride yüz fotoğrafı yoktur.

/** İlk harfi tr-TR kurallarıyla büyütür: "şükrü" → "Ş", "ıraz" → "I", "ilker" → "İ". */
function firstLetter(s: string): string {
  const first = Array.from(s.trim())[0];
  return first ? first.toLocaleUpperCase('tr-TR') : '';
}

/** "Şükrü Çağlar" → "ŞÇ". */
export function initials(first: string, last: string): string {
  return firstLetter(first) + firstLetter(last);
}

export type AvatarSize = 'sm' | 'md' | 'lg';

export interface AvatarPerson {
  firstName: string;
  lastName: string;
}

/** 1–8: departman aksanı (tokens.css --dept-N). */
export type DeptTone = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export function Avatar({ person, size = 'md', tone, decorative = true }: {
  person: AvatarPerson;
  size?: AvatarSize;
  tone?: DeptTone;
  /** Yanında ad yazıyorsa rozet ekran okuyucudan gizlenir. */
  decorative?: boolean;
}) {
  const text = initials(person.firstName, person.lastName);
  const label = `${person.firstName} ${person.lastName}`.trim();
  return (
    <span
      className={`avatar avatar--${size}${tone ? ` avatar--tone tone-${tone}` : ''}`}
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    >
      {text}
    </span>
  );
}
