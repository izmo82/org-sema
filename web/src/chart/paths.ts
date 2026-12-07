// Bağlantı çizgisi yolları (saf, dünya biriminde). Edges.tsx bunları düğümlerin Motion değerleriyle her karede çağırır.

const R = 6;

interface Box { x: number; y: number; w: number; h: number }

/** Dik açılı ağaç bağı: ebeveynin altından ortak hatta, oradan çocuğun üstüne; köşeler hafif yuvarlak. */
export function elbowPath(px: number, py: number, busY: number, cx: number, cy: number): string {
  const dx = cx - px;
  if (Math.abs(dx) < 1) return `M${px},${py}V${cy}`;
  const r = Math.min(R, Math.abs(dx) / 2, Math.max(0, busY - py), Math.max(0, cy - busY));
  const sx = Math.sign(dx);
  return `M${px},${py}V${busY - r}Q${px},${busY} ${px + sx * r},${busY}H${cx - sx * r}Q${cx},${busY} ${cx},${busY + r}V${cy}`;
}

/** Izgara/sütun bağı: ortak hattan sütunun solundaki omurgaya, omurgadan karta kısa çentik. */
export function combPath(px: number, py: number, busY: number, spineX: number, cy: number, cx: number): string {
  return `M${px},${py}V${busY}H${spineX}V${cy}H${cx}`;
}

/**
 * Kap dışı yönetici bağı (kesikli). Kişi yöneticinin altındaysa yöneticinin altından kişinin üstüne yumuşak eğri;
 * aynı derinlikte ya da yukarıdaysa birbirine bakan yan kenarlardan yatay S eğrisi. Kontrol noktaları iki ucun
 * arasında kalır, eğri kendi üstüne dönmez.
 */
export function managerPath(m: Box, p: Box): string {
  const mb = m.y + m.h;
  if (p.y >= mb + 8) {
    const mx = m.x + m.w / 2;
    const cx = p.x + p.w / 2;
    const mid = mb + (p.y - mb) / 2;
    return `M${mx},${mb}C${mx},${mid} ${cx},${mid} ${cx},${p.y}`;
  }
  const right = p.x + p.w / 2 >= m.x + m.w / 2;
  const sx = right ? m.x + m.w : m.x;
  const ex = right ? p.x : p.x + p.w;
  const sy = m.y + m.h / 2;
  const ey = p.y + p.h / 2;
  const mx = sx + (ex - sx) / 2;
  return `M${sx},${sy}C${mx},${sy} ${mx},${ey} ${ex},${ey}`;
}
