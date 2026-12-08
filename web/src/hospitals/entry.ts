// Pano çizildikten sonra doğan içeriğin girişi (Task 13 fix round 1, C1/D1). Taşınıp gelen satır ya da grup, açılan
// grubun listesi, yeni departman bölümü yüksekliği 0'dan açılarak ve solukluktan belirerek girer: doğduğu çizimde
// yüksekliği 0 olduğu için kardeşleri yer değiştirmez (Motion yerleşim yayı başlamaz), açıldıkça onları akışla iter.
// Böylece kayan bir başlık hiçbir an yeni satırların üstünden geçmez. Giriş bitince taşma kırpması kalkar (odak
// halkası, menü). İlk yüklemede ve iç içe doğan içerikte (üstü zaten açılıyorsa) giriş yok.
import { useCallback, useState } from 'react';

export const ENTER_FROM = { height: 0, opacity: 0 } as const;
export const ENTER_TO = { height: 'auto', opacity: 1 } as const;

/**
 * Kişi satırı girişi: satırın kendi dikey dolgusu (.roster-row, --s-2) da 0'dan açılır. Yoksa border-box satır
 * yükseklik 0'da bile dolgu kadar (~16 px) yer kaplar; açık bir listeye doğan satır kardeşlerini o an iter ve kırpma
 * altında içeriğinin bir kısmı görünür (fix round 2, R1). Hedef CSS değişkeni: dolgu belirteçten gelir.
 */
export const ROW_ENTER_FROM = { ...ENTER_FROM, paddingTop: 0, paddingBottom: 0 } as const;
export const ROW_ENTER_TO = { ...ENTER_TO, paddingTop: 'var(--s-2)', paddingBottom: 'var(--s-2)' } as const;

/** Girişin süresi ve eğrisi: --dur-base, --ease-out (tokens.css); azaltılmış harekette anlık. */
export const enterTransition = (reduce: boolean) => (reduce ? { duration: 0 } : { duration: 0.2, ease: [0.16, 1, 0.3, 1] as const });

/** Öğe giriş yapıyor mu (yalnız doğduğu çizimdeki `enter` okunur); `done` giriş bitince çağrılır. */
export function useEntry(enter: boolean) {
  const [entering, setEntering] = useState(enter);
  const done = useCallback(() => setEntering(false), []);
  return { entering, done: entering ? done : undefined };
}
