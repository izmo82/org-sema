// Akış şeritleri: üstte kaynak çubuğu (kaynak toplamı; hedef payları, kaynakta kalan ve dağıtılamayan dilimleri),
// altında her hedef için bir şerit. Şeritler kaynak toplamına oranlıdır ve kaynak çubuğundaki dilimlerinin tam altında
// başlar: göz şeridi kaynağa bağlar. Grafik kitaplığı yok; CSS konumu (`--x`, `--w` özel özellikleri, CSSOM) ile
// çizilir. "Dağıt"ta kaynak çubuğu soldan açılır, şeritler kendi dilimlerinden sırayla büyür; sonradan kaynak ya da
// kapsam değişirse yeniden oynamaz, şeritler yeni yerlerine CSS geçişiyle kayar. Azaltılmış harekette anlık.
// Üstüne gelme vurgusu yalnız fareyle (dokunmada kalıcı soluklaşma olmasın).
// Renk: mürekkep tonları (bordo yalnız eylem/senaryo); dağıtılamayan taralı, rengin yanında her zaman metin.
import { motion } from 'motion/react';
import { useId, useState, type CSSProperties } from 'react';
import { CountUp } from '../components/CountUp.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { springs } from '../motion.ts';
import type { AllocationView } from './model.ts';

const money = (n: number) => fmt.money(n);
const pos = (offsetBp: number, shareBp: number) => ({ '--x': `${offsetBp / 100}%`, '--w': `${shareBp / 100}%` }) as CSSProperties;

/** Kaynak çubuğu ve şeritlerin sırası: hedefler (azalan), kaynakta kalan, dağıtılamayan. */
type Kind = 'target' | 'retained' | 'undistributable';
interface Strip { key: string; kind: Kind; name: string; annual: number; shareBp: number; offsetBp: number }

function strips(v: AllocationView): Strip[] {
  const out: Strip[] = v.flows.map((f) => ({ key: f.hospital.id, kind: 'target', name: f.hospital.name, annual: f.annual, shareBp: f.shareBp, offsetBp: f.offsetBp }));
  const after = v.shares.distributed;
  if (v.retained > 0) out.push({ key: 'retained', kind: 'retained', name: t('allocation.retained'), annual: v.retained, shareBp: v.shares.retained, offsetBp: after });
  if (v.undistributable > 0) {
    out.push({ key: 'undistributable', kind: 'undistributable', name: t('allocation.undistributable'), annual: v.undistributable, shareBp: v.shares.undistributable, offsetBp: after + v.shares.retained });
  }
  return out;
}

export function AllocationFlow({ view, reveal }: {
  view: AllocationView;
  /** "Dağıt"ın açılışı: ilk çizimde çubuk ve şeritler büyür, tutarlar 0'dan sayar (azaltılmış harekette false). */
  reveal: boolean;
}) {
  const titleId = useId();
  const [hl, setHl] = useState<string | null>(null);
  const list = strips(view);
  return (
    <section className="alloc-panel alloc-flow" aria-labelledby={titleId}>
      <header className="alloc-panel__head">
        <h2 id={titleId} className="alloc-panel__title">{t('allocation.flowTitle')}</h2>
        <p className="alloc-panel__caption">{t('allocation.flowCaption')}</p>
      </header>
      <div className="alloc-flow__grid" data-hl={hl !== null ? '' : undefined}>
        <div className="alloc-flow__row alloc-flow__row--source">
          <span className="alloc-flow__name">{t('allocation.flowSource', { name: view.source.name })}</span>
          <motion.span
            className="alloc-flow__bar"
            aria-hidden="true"
            initial={reveal ? { scaleX: 0 } : false}
            animate={{ scaleX: 1 }}
            transition={springs.snappy}
          >
            {list.map((s) => (
              <span key={s.key} className={`alloc-flow__seg alloc-flow__seg--${s.kind}`} data-on={hl === s.key ? '' : undefined} style={pos(s.offsetBp, s.shareBp)} />
            ))}
          </motion.span>
          <span className="alloc-flow__value num"><CountUp value={view.total} format={money} from={reveal ? 0 : undefined} /></span>
        </div>
        {list.length === 0 ? (
          <p className="alloc-flow__none">{t('allocation.noPeople')}</p>
        ) : (
          <ol className="alloc-flow__rows" aria-label={t('allocation.flowTitle')}>
            {list.map((s, i) => (
              <li
                key={s.key}
                className={`alloc-flow__row alloc-flow__row--${s.kind}`}
                data-on={hl === s.key ? '' : undefined}
                onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHl(s.key); }}
                onPointerLeave={() => setHl((k) => (k === s.key ? null : k))}
              >
                <span className="alloc-flow__name">
                  {s.kind === 'target' && <Icon name="arrowRight" size={16} className="alloc-flow__arrow" />}
                  <span className="alloc-flow__label">{s.name}</span>
                </span>
                <span className="alloc-flow__track" aria-hidden="true">
                  <motion.span
                    className={`alloc-flow__fill alloc-flow__fill--${s.kind}`}
                    style={pos(s.offsetBp, s.shareBp)}
                    initial={reveal ? { scaleX: 0 } : false}
                    animate={{ scaleX: 1 }}
                    transition={{ ...springs.snappy, delay: 0.16 + i * 0.07 }}
                  />
                </span>
                <span className="alloc-flow__value num">
                  <CountUp value={s.annual} format={money} from={reveal ? 0 : undefined} />
                  <span className="alloc-flow__share">{t('allocation.flowShare', { pct: fmt.pct(s.shareBp) })}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        {view.flows.length === 0 && list.length > 0 && <p className="alloc-flow__none">{t('allocation.flowNone')}</p>}
      </div>
    </section>
  );
}
