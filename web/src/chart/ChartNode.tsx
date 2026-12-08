// Şema düğümü: tek katman içinde mutlak konumlu kart. Konum (x, y), ayrıntı ölçeği (k) ve giriş/çıkış opaklığı Motion
// değerlerinden gelir (yalnız transform ve opacity canlanır). Olaylar OrgChart'ta tek noktadan (temsilci) dinlenir;
// düğüm yalnız çizer. role=treeitem; dolaşan tabindex OrgChart'ta.
// Senaryo düzenlemede (Task 11) kişi ve birim düğümleri dnd-kit sürüklenebilirine bağlanır (DragBind); bırakma hedefi
// ve fark durumları sınıf olarak gelir (canvas.css). Senaryo farkının etiketi (Yeni / Taşındı / Kaldırıldı / Eski yer)
// rengin yanında metin olarak görünür ve ekran okuyucu etiketine eklenir.
import { useDraggable } from '@dnd-kit/react';
import { motion, type MotionValue } from 'motion/react';
import { memo, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '../components/Icon.tsx';
import type { DiffMark } from '../scenario/model.ts';
import { Avatar, type DeptTone } from '../components/Avatar.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { CardData } from './cardData.ts';
import { hiddenBadge, hiddenText, type TreeItemInfo } from './chartNav.ts';
import type { LaidOutNode } from './layout.ts';
import { nodeAccessibleName } from './nodeLabel.ts';
import { photoUrl, usePhotoRev } from './photoRev.ts';

export interface NodeMV {
  x: MotionValue<number>;
  y: MotionValue<number>;
  /** Ayrıntı ölçeği (DETAIL_K); kart kendi boyunda çizilir, dönüşümle büyür. */
  k: MotionValue<number>;
  o: MotionValue<number>;
}

/** Fotoğraf varsa sunucudan (yalnız hasPhoto iken istenir), yüklenemezse baş harf rozeti. */
export function PersonAvatar({ personId, firstName, lastName, hasPhoto, tone, size = 'md' }: {
  personId: string; firstName: string; lastName: string; hasPhoto: boolean; tone: DeptTone | null; size?: 'md' | 'lg';
}) {
  const rev = usePhotoRev(personId);
  // yeni fotoğraf (rev) önceki yükleme hatasını sıfırlar
  const [failed, setFailed] = useState<number | null>(null);
  if (hasPhoto && failed !== rev) {
    return (
      <img
        className={`avatar avatar--${size} avatar--photo`}
        src={photoUrl(personId, rev)}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(rev)}
      />
    );
  }
  return <Avatar person={{ firstName, lastName }} size={size} tone={tone ?? undefined} />;
}

const money = (v: number | null) => (v === null ? t('fmt.empty') : fmt.moneyCompact(v));

function GroupBody({ node, card }: { node: LaidOutNode; card: CardData | null }) {
  if (!card || card.kind === 'person') return null;
  const empty = card.headcount === 0;
  // Kardeşler arasındaki {' '}: ızgara/esnek kapta çizilmez; metin olarak ayırır ("Müdürlük" + "8 kişi" tek sözcük
  // okunmaz; erişilebilir ad ile görünen metin karşılaştırması, WCAG 2.5.3).
  return (
    <>
      <span className="node__name">{card.name}</span>{' '}
      {(node.kind === 'unit' || node.kind === 'department') && (
        <><span className="node__sub">{card.head ? `${t('chart.head')}: ${card.head.name}` : t('chart.headNone')}</span>{' '}</>
      )}
      <span className="node__meta">
        {empty ? (
          <span className="node__empty">{t('chart.noPeople')}</span>
        ) : (
          <>
            <span>{t('chart.people', { n: card.headcount })}</span>
            {node.kind === 'department' && card.unitCount ? <>{' '}<span>{t('chart.units', { n: card.unitCount })}</span></> : null}
          </>
        )}{' '}
        <span className="node__cost num">{money(card.annual)}</span>
      </span>
    </>
  );
}

function PersonBody({ card, tone }: { card: CardData | null; tone: DeptTone | null }) {
  if (!card || card.kind !== 'person') return null;
  return (
    <>
      <PersonAvatar personId={card.personId} firstName={card.firstName} lastName={card.lastName} hasPhoto={card.hasPhoto} tone={tone} />
      <span className="node__text">
        <span className="node__name">{card.name}</span>{' '}
        <span className="node__sub">{card.title}</span>
      </span>
    </>
  );
}

/** dnd-kit sürüklenebiliri: yalnız düzenlenebilir düğümde bağlanır (diğerleri hiç kaydolmaz). Hastane panosu da kullanır. */
export function DragBind({ id, element }: { id: string; element: RefObject<HTMLElement | null> }) {
  const { ref } = useDraggable({ id, element });
  // useDraggable öğeyi kendi düzen etkisinde okur; ilk çizimde o an üst düğümün ref'i henüz bağlı değildir (çocuğun
  // etkisi önce çalışır) ve başka bir yeniden çizim gelmezse kart hiç sürüklenmez (ör. küçük şema, dokunulmamış sayfa).
  // Edilgin etki bütün bağlamalardan sonra çalışır: öğe ilk çizimde kesin bağlanır.
  useEffect(() => { if (element.current) ref(element.current); }, [ref, element]);
  return null;
}

export type DropState = 'valid' | 'invalid' | null;
export type DragRole = 'source' | 'hidden' | null;

export const ChartNode = memo(function ChartNode({
  node, mv, info, card, srLabel, tone, focusable, selected, exiting, registerEl, draggable = false, dropState = null, dragRole = null, diff,
}: {
  node: LaidOutNode;
  mv: NodeMV;
  info: TreeItemInfo | undefined;
  card: CardData | null;
  srLabel: string;
  tone: DeptTone | null;
  focusable: boolean;
  selected: boolean;
  exiting?: boolean;
  registerEl: (id: string, el: HTMLElement | null) => void;
  /** Senaryo düzenlemede sürüklenebilir (kişi, birim). */
  draggable?: boolean;
  /** Sürükleme sürerken bu düğüm geçerli / geçersiz hedef mi (sürükleme başında bir kez hesaplanır). */
  dropState?: DropState;
  /** Sürüklenen kartın kaynağı (soluk) ya da bırakınca oturan kopya gelene kadar gizli. */
  dragRole?: DragRole;
  diff?: DiffMark;
}) {
  const elRef = useRef<HTMLElement | null>(null);
  const setRef = useCallback((el: HTMLElement | null) => {
    elRef.current = el;
    registerEl(node.id, el);
  }, [registerEl, node.id]);
  const cls = [
    'node',
    `node--${node.kind}`,
    tone ? `tone-${tone}` : '',
    exiting ? 'is-exiting' : '',
    draggable && !exiting ? 'is-draggable' : '',
    dragRole === 'source' ? 'is-drag-source' : dragRole === 'hidden' ? 'is-drag-hidden' : '',
  ].filter(Boolean).join(' ');
  const body = [
    'node__body',
    node.dimmed ? 'is-dimmed' : '',
    selected ? 'is-selected' : '',
    dropState === 'valid' ? 'is-drop-valid' : dropState === 'invalid' ? 'is-drop-invalid' : '',
    diff === 'added' ? 'diff-added' : diff === 'removed' ? 'diff-removed' : diff === 'moved' ? 'diff-moved' : diff === 'ghost' ? 'diff-moved-ghost' : '',
  ].filter(Boolean).join(' ');
  // rozet adlı ("+4 birim · 1 kişi"); başlık ve ekran okuyucu metni aynı dökümü söyler
  const more = node.hiddenChildCount > 0;
  const hiddenList = more ? hiddenText(node.hidden) : '';
  const label = nodeAccessibleName(srLabel, more ? node.hidden : null, diff);
  return (
    <motion.div
      ref={setRef}
      className={cls}
      data-node-id={exiting ? undefined : node.id}
      data-draggable={draggable && !exiting ? 'true' : undefined}
      style={{ x: mv.x, y: mv.y, scale: mv.k, opacity: mv.o, originX: 0, originY: 0 }}
      {...(exiting
        ? { 'aria-hidden': true }
        : {
          role: 'treeitem',
          'aria-label': label,
          'aria-level': info?.level,
          'aria-setsize': info?.setSize,
          'aria-posinset': info?.posInSet,
          'aria-expanded': info?.expanded,
          'aria-selected': selected,
          tabIndex: focusable ? 0 : -1,
        })}
    >
      <div className={body} aria-hidden="true">
        {node.kind === 'person' ? <PersonBody card={card} tone={tone} /> : <GroupBody node={node} card={card} />}
      </div>{' '}
      {diff && <span className={`node__diff node__diff--${diff}`} aria-hidden="true">{t(`diff.tag.${diff}`)}</span>}{' '}
      {draggable && !exiting && (
        <span className="node__grip" title={t('dnd.grip')} aria-hidden="true"><Icon name="grip" size={14} /></span>
      )}
      {draggable && !exiting && <DragBind id={node.id} element={elRef} />}
      {more && (
        <span className="node__more" data-action="expand" title={t('chart.hiddenTitle', { list: hiddenList })} aria-hidden="true">
          {hiddenBadge(node.hidden)}
        </span>
      )}
    </motion.div>
  );
});
