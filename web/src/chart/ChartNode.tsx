// Şema düğümü: tek katman içinde mutlak konumlu kart. Konum (x, y), ayrıntı ölçeği (k) ve giriş/çıkış opaklığı Motion
// değerlerinden gelir (yalnız transform ve opacity canlanır). Olaylar OrgChart'ta tek noktadan (temsilci) dinlenir;
// düğüm yalnız çizer. role=treeitem; dolaşan tabindex OrgChart'ta.
import { motion, type MotionValue } from 'motion/react';
import { memo, useState } from 'react';
import { Avatar, type DeptTone } from '../components/Avatar.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { CardData } from './cardData.ts';
import { hiddenBadge, hiddenText, type TreeItemInfo } from './chartNav.ts';
import type { LaidOutNode } from './layout.ts';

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
  const [failed, setFailed] = useState(false);
  if (hasPhoto && !failed) {
    return (
      <img
        className={`avatar avatar--${size} avatar--photo`}
        src={`/api/people/${encodeURIComponent(personId)}/photo`}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
      />
    );
  }
  return <Avatar person={{ firstName, lastName }} size={size} tone={tone ?? undefined} />;
}

const money = (v: number | null) => (v === null ? t('fmt.empty') : fmt.moneyCompact(v));

function GroupBody({ node, card }: { node: LaidOutNode; card: CardData | null }) {
  if (!card || card.kind === 'person') return null;
  const empty = card.headcount === 0;
  return (
    <>
      <span className="node__name">{card.name}</span>
      {(node.kind === 'unit' || node.kind === 'department') && (
        <span className="node__sub">{card.head ? `${t('chart.head')}: ${card.head.name}` : t('chart.headNone')}</span>
      )}
      <span className="node__meta">
        {empty ? (
          <span className="node__empty">{t('chart.noPeople')}</span>
        ) : (
          <>
            <span>{t('chart.people', { n: card.headcount })}</span>
            {node.kind === 'department' && card.unitCount ? <span>{t('chart.units', { n: card.unitCount })}</span> : null}
          </>
        )}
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
        <span className="node__name">{card.name}</span>
        <span className="node__sub">{card.title}</span>
      </span>
    </>
  );
}

export const ChartNode = memo(function ChartNode({ node, mv, info, card, srLabel, tone, focusable, selected, exiting, registerEl }: {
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
}) {
  const cls = [
    'node',
    `node--${node.kind}`,
    tone ? `tone-${tone}` : '',
    exiting ? 'is-exiting' : '',
  ].filter(Boolean).join(' ');
  const body = ['node__body', node.dimmed ? 'is-dimmed' : '', selected ? 'is-selected' : ''].filter(Boolean).join(' ');
  // rozet adlı ("+4 birim · 1 kişi"); başlık ve ekran okuyucu metni aynı dökümü söyler
  const more = node.hiddenChildCount > 0;
  const hiddenList = more ? hiddenText(node.hidden) : '';
  const label = more ? `${srLabel}, ${t('chart.hiddenSr', { list: hiddenList })}` : srLabel;
  return (
    <motion.div
      ref={(el) => registerEl(node.id, el)}
      className={cls}
      data-node-id={exiting ? undefined : node.id}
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
      </div>
      {more && (
        <span className="node__more" data-action="expand" title={t('chart.hiddenTitle', { list: hiddenList })} aria-hidden="true">
          {hiddenBadge(node.hidden)}
        </span>
      )}
    </motion.div>
  );
});
