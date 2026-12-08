// Sessiz odak (Task 17 fix round 1, R1). Kod odağı taşıdığında (iletişim kutusu kapanınca açan öğeye dönüş, yeni eklenen
// düğüme gidiş, çizilmeyen düğümden görünür ataya düşüş) tarayıcı bunu çoğu zaman :focus-visible sayar ve odakla açılan
// bilgi kartı kendiliğinden açılırdı (telefonda fark şeridini ve komut satırını örterek). Odak halkası korunur; yalnız kart
// açılmaz. Sessizlik kullanıcının bir sonraki tuşu ya da işaretçi basışıyla kalkar: Tab ve oklarla kendi hareketi kartı
// hemen açar, üzerine gelme (120 ms) ve dokunma her zamanki gibi çalışır.

export interface QuietFocus {
  /** Sıradaki kod odağı (ve kullanıcı bir şey yapana kadar sonrakiler) kart açmaz. */
  quiet(): void;
  isQuiet(): boolean;
  /** Odakla kart açılır mı: odak görünür (klavye) ve sessiz değil. */
  opensCard(el: { matches(selector: string): boolean }): boolean;
}

/** `target` kullanıcı girdisinin dinlendiği yer (tarayıcıda window; yakalama evresinde, işleyicilerden önce). */
export function createQuietFocus(target: EventTarget): QuietFocus {
  let quiet = false;
  const wake = () => { quiet = false; };
  target.addEventListener('keydown', wake, true);
  target.addEventListener('pointerdown', wake, true);
  return {
    quiet() { quiet = true; },
    isQuiet: () => quiet,
    opensCard: (el) => !quiet && el.matches(':focus-visible'),
  };
}

let shared: QuietFocus | null = null;
/** Uygulama genelinde tek örnek (tarayıcıda). */
export function quietFocus(): QuietFocus {
  shared ??= createQuietFocus(window);
  return shared;
}
