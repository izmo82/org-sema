// PDF raporu için kişi fotoğrafları (2026-12-22): yalnız fotoğrafı olanlar, oturum çereziyle mevcut fotoğraf ucundan;
// en fazla 6 eşzamanlı istek. Yüklenemeyen ya da küçültülemeyen fotoğrafta kişi haritada olmaz (raporda baş harf
// rozeti); hiçbir hata raporu durdurmaz. Fotoğraflar yalnız bellekte; hiçbir yere yazılmaz, günlüğe düşmez.
import { photoUrl } from '../../chart/photoRev.ts';

export interface PhotoLoadOptions {
  fetch: typeof globalThis.fetch;
  resize: (b: Blob) => Promise<string>;
  onProgress: (done: number, total: number) => void;
  concurrency?: number;
  /** Tek fotoğraf isteğinin süresi; dolunca istek bırakılır, kişi rozetle çıkar (yanıtsız istek düğmeyi kilitlemesin). */
  timeoutMs?: number;
}

export async function loadPhotos(people: readonly { id: string; hasPhoto: boolean }[], o: PhotoLoadOptions): Promise<Map<string, string>> {
  const queue = people.filter((p) => p.hasPhoto).map((p) => p.id);
  const total = queue.length;
  const out = new Map<string, string>();
  let done = 0;
  o.onProgress(0, total);
  const one = async (id: string) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 10_000);
    try {
      const r = await o.fetch(photoUrl(id, 0), { credentials: 'same-origin', signal: ctrl.signal });
      if (r.ok) out.set(id, await o.resize(await r.blob()));
    } catch {
      // yüklenemeyen fotoğraf: kişi rozetle görünür (ayrıntı günlüğe yazılmaz)
    } finally {
      clearTimeout(timer);
      done += 1;
      o.onProgress(done, total);
    }
  };
  let next = 0;
  const worker = async () => {
    while (next < queue.length) await one(queue[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(o.concurrency ?? 6, total) }, worker));
  // sıra kararlı: istek sırasıyla
  return new Map(queue.filter((id) => out.has(id)).map((id) => [id, out.get(id)!]));
}

/**
 * Tarayıcıda: fotoğrafı kare kırpıp (ortadan) `size` piksele küçültür, beyaz zemin üzerinde daire maskesiyle JPEG
 * data URL döndürür (sayfa beyaz olduğu için köşeler görünmez; dosya küçük kalır).
 */
export async function resizeToJpeg(blob: Blob, size = 192): Promise<string> {
  const bmp = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
    const side = Math.min(bmp.width, bmp.height);
    ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    bmp.close();
  }
}
