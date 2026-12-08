// Pano çizildikten sonra doğan içeriğin girişi (Task 13 fix round 1, C1/D1). Taşınıp gelen satır ya da grup, açılan
// grubun listesi, yeni departman bölümü yüksekliği 0'dan açılarak ve solukluktan belirerek girer: doğduğu çizimde
// yüksekliği 0 olduğu için kardeşleri yer değiştirmez (Motion yerleşim yayı başlamaz), açıldıkça onları akışla iter.
// Böylece kayan bir başlık hiçbir an yeni satırların üstünden geçmez. Giriş bitince taşma kırpması kalkar (odak
// halkası, menü). İlk yüklemede ve iç içe doğan içerikte (üstü zaten açılıyorsa) giriş yok.
import { useCallback, useState } from 'react';

export const ENTER_FROM = { height: 0, opacity: 0 } as const;
export const ENTER_TO = { height: 'auto', opacity: 1 } as const;

/** Girişin süresi ve eğrisi: --dur-base, --ease-out (tokens.css); azaltılmış harekette anlık. */
export const enterTransition = (reduce: boolean) => (reduce ? { duration: 0 } : { duration: 0.2, ease: [0.16, 1, 0.3, 1] as const });

/** Öğe giriş yapıyor mu (yalnız doğduğu çizimdeki `enter` okunur); `done` giriş bitince çağrılır. */
export function useEntry(enter: boolean) {
  const [entering, setEntering] = useState(enter);
  const done = useCallback(() => setEntering(false), []);
  return { entering, done: entering ? done : undefined };
}
