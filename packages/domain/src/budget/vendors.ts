import { normName } from './match.ts';

/** Eşanlam haritası anahtarı `normName(from)`, değeri hedef ad. Eşanlam yoksa kırpılmış metin; boşsa null. */
export function resolveVendor(raw: string | null, aliases: Map<string, string>): string | null {
  const t = raw?.trim() ?? '';
  if (t === '') return null;
  return aliases.get(normName(t)) ?? t;
}

function pick(main: string | null, other: string | null): string | null {
  const m = main?.trim() ?? '';
  if (m === '') return null;
  if (normName(m) === 'diger') {
    const o = other?.trim() ?? '';
    return o === '' ? null : o;
  }
  return m;
}

/** OPEX firması: Faturalayan ("Diğer" ise "Diğer ise" metni); boşsa aynı kuralla Tedarikçi; ikisi de boşsa null. */
export function vendorFromOpex(
  faturalayan: string | null,
  faturalayanDiger: string | null,
  tedarikci: string | null,
  tedarikciDiger: string | null,
): string | null {
  return pick(faturalayan, faturalayanDiger) ?? pick(tedarikci, tedarikciDiger);
}
