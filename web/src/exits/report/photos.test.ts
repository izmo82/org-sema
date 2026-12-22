import { describe, expect, it } from 'vitest';
import { loadPhotos } from './photos.ts';

function fakeFetch(fail: Set<string> = new Set(), throwing: Set<string> = new Set()) {
  let inFlight = 0;
  let peak = 0;
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 2));
    inFlight -= 1;
    const id = decodeURIComponent(url.split('/')[3]!);
    if (throwing.has(id)) throw new TypeError('ağ');
    if (fail.has(id)) return new Response('', { status: 404 });
    return new Response(new Blob([id]), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls, peak: () => peak };
}
const resize = async (b: Blob) => `data:image/jpeg;base64,${btoa(await b.text())}`;
const people = (n: number, photo = true) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, hasPhoto: photo }));

describe('loadPhotos', () => {
  it('yalnız fotoğraflı kişiler istenir; en fazla 6 eşzamanlı istek', async () => {
    const f = fakeFetch();
    const out = await loadPhotos([...people(20), { id: 'x', hasPhoto: false }], { fetch: f.fetch, resize, onProgress: () => {} });
    expect(out.size).toBe(20);
    expect(f.calls.map((c) => c.url)).not.toContain('/api/people/x/photo');
    expect(f.peak()).toBeLessThanOrEqual(6);
    expect(f.peak()).toBeGreaterThan(1);
    expect(out.get('p3')).toBe(`data:image/jpeg;base64,${btoa('p3')}`);
  });

  it('404 ya da ağ hatası: o kişi haritada yok, diğerleri var, hata fırlatılmaz', async () => {
    const f = fakeFetch(new Set(['p1']), new Set(['p2']));
    const out = await loadPhotos(people(4), { fetch: f.fetch, resize, onProgress: () => {} });
    expect([...out.keys()].sort()).toEqual(['p0', 'p3']);
  });

  it('küçültme hatası da kişiyi düşürür, raporu durdurmaz', async () => {
    const f = fakeFetch();
    const bad = async (b: Blob) => { if ((await b.text()) === 'p0') throw new Error('bozuk'); return 'data:x'; };
    const out = await loadPhotos(people(2), { fetch: f.fetch, resize: bad, onProgress: () => {} });
    expect([...out.keys()]).toEqual(['p1']);
  });

  it('onProgress her tamamlanışta; ilk (0, n), son (n, n)', async () => {
    const f = fakeFetch(new Set(['p1']));
    const seen: [number, number][] = [];
    await loadPhotos(people(3), { fetch: f.fetch, resize, onProgress: (d, n) => seen.push([d, n]) });
    expect(seen[0]).toEqual([0, 3]);
    expect(seen.at(-1)).toEqual([3, 3]);
    expect(seen).toHaveLength(4);
  });

  it('istek /api/people/{id}/photo adresine, same-origin kimlikle', async () => {
    const f = fakeFetch();
    await loadPhotos([{ id: 'a b', hasPhoto: true }], { fetch: f.fetch, resize, onProgress: () => {} });
    expect(f.calls[0]!.url).toBe('/api/people/a%20b/photo');
    expect(f.calls[0]!.init).toMatchObject({ credentials: 'same-origin' });
    expect(f.calls[0]!.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('yanıt vermeyen fotoğraf isteği süre dolunca bırakılır: kişi rozetle, rapor sürer', async () => {
    const hang = ((url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      if (url.includes('/p0/')) {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('zaman aşımı', 'TimeoutError')));
        return; // hiç yanıt yok
      }
      resolve(new Response(new Blob(['x']), { status: 200 }));
    })) as unknown as typeof globalThis.fetch;
    const seen: [number, number][] = [];
    const out = await loadPhotos(people(2), { fetch: hang, resize, onProgress: (d, n) => seen.push([d, n]), timeoutMs: 20 });
    expect([...out.keys()]).toEqual(['p1']);
    expect(seen.at(-1)).toEqual([2, 2]);
  });

  it('fotoğraflı kimse yoksa istek yok, ilerleme (0, 0)', async () => {
    const f = fakeFetch();
    const seen: [number, number][] = [];
    const out = await loadPhotos(people(2, false), { fetch: f.fetch, resize, onProgress: (d, n) => seen.push([d, n]) });
    expect(out.size).toBe(0);
    expect(f.calls).toHaveLength(0);
    expect(seen).toEqual([[0, 0]]);
  });
});
