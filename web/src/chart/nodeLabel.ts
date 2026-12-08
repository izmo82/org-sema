// Şema düğümünün ekran okuyucu adı (role=treeitem, aria-label). WCAG 2.5.3 (görünen etiket adda): ad, kartta görünen
// metni aynı sırayla içerir (ad, sorumlu, kişi/birim sayısı, kısa maliyet, fark etiketi, gizli rozeti); görünmeyen ek
// bilgi (tür, tam yıllık maliyet, farkın anlamı) parantez içinde eklenir. Sesli komut kullanan kişi gördüğünü söyler;
// ekran okuyucu eskisi kadar (fazlasıyla) bilgi alır. Baş harf rozeti süs (aria-hidden, CSS ile çizilir; Avatar.tsx).
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { DiffMark } from '../scenario/model.ts';
import type { CardData } from './cardData.ts';
import { hiddenBadge } from './chartNav.ts';
import type { HiddenCounts } from './layout.ts';

/** Kart gövdesinin adı (ChartNode GroupBody / PersonBody ile aynı sıra). OrgChart düğüm başına bir kez hesaplar. */
export function nodeSrLabel(card: CardData | null): string {
  if (!card) return '';
  const cost = card.annual === null ? t('fmt.empty') : fmt.money(card.annual);
  if (card.kind === 'person') return t('chart.sr.person', { name: card.name, title: card.title, cost });
  const parts = [card.kind === 'root' ? card.name : t(`chart.sr.kind.${card.kind}`, { name: card.name })];
  if (card.kind === 'department' || card.kind === 'unit') parts.push(card.head ? `${t('chart.head')}: ${card.head.name}` : t('chart.headNone'));
  if (card.headcount === 0) parts.push(t('chart.noPeople'));
  else {
    parts.push(t('chart.people', { n: card.headcount }));
    if (card.kind === 'department' && card.unitCount) parts.push(t('chart.units', { n: card.unitCount }));
  }
  parts.push(card.annual === null ? t('fmt.empty') : t('chart.sr.cost', { compact: fmt.moneyCompact(card.annual), cost }));
  return parts.join(', ');
}

/** Gövde adına senaryo farkı etiketi ve gizli öğe rozeti eklenir (kartta bu sırayla görünürler). */
export function nodeAccessibleName(base: string, hidden: HiddenCounts | null, diff?: DiffMark): string {
  const parts = [base];
  if (diff) parts.push(t(`chart.sr.diff.${diff}`, { tag: t(`diff.tag.${diff}`) }));
  const badge = hidden ? hiddenBadge(hidden) : '';
  if (badge) parts.push(t('chart.sr.hidden', { badge }));
  return parts.join(', ');
}
