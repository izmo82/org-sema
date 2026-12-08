// Şema düğümünün erişilebilir adı görünen metni içerir (WCAG 2.5.3 "Label in Name"; axe kuralı
// label-content-name-mismatch, Task 17 e2e erişilebilirlik taramasında "serious"). Düğüm, OrgChart'taki gibi çizilir;
// görünen metin işaretlemedeki metin düğümlerinden, ad aria-label'dan alınır ve axe'nin yöntemiyle karşılaştırılır:
// NFKD, parantez içi atılır, harf/rakam dışı ayırıcı, küçük harf; görünen sözcükler adda kesintisiz sırayla geçmeli.
// Ad, eski içeriği de korur (tür, tam yıllık maliyet, senaryo farkı, gizli öğeler): ekran okuyucu bilgi kaybetmez.
import { motionValue } from 'motion/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fmt } from '../format.ts';
import type { DiffMark } from '../scenario/model.ts';
import type { CardData, GroupCard, PersonCard } from './cardData.ts';
import { ChartNode } from './ChartNode.tsx';
import type { HiddenCounts, LaidOutNode } from './layout.ts';
import { nodeSrLabel } from './nodeLabel.ts';

const mv = { x: motionValue(0), y: motionValue(0), k: motionValue(1), o: motionValue(1) };
const NONE: HiddenCounts = { departments: 0, units: 0, people: 0 };

function laid(kind: LaidOutNode['kind'], hidden: HiddenCounts = NONE): LaidOutNode {
  const n = hidden.departments + hidden.units + hidden.people;
  return { id: kind === 'root' ? 'root' : `${kind === 'department' ? 'dep' : kind === 'unit' ? 'unit' : 'per'}:x`, kind, refId: 'x', x: 0, y: 0, w: 200, h: 80, parentId: null, collapsed: false, hiddenChildCount: n, hidden, dimmed: false };
}

function render(node: LaidOutNode, card: CardData, diff?: DiffMark) {
  const html = renderToStaticMarkup(createElement(ChartNode, {
    node, mv, info: { level: 1, setSize: 1, posInSet: 1, expanded: undefined }, card, srLabel: nodeSrLabel(card), tone: 2,
    focusable: true, selected: false, registerEl: () => {}, diff,
  }));
  const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const name = decode(/aria-label="([^"]*)"/.exec(html)?.[1] ?? '');
  // Görünen metin axe gibi: metin düğümleri ayırıcısız birleştirilir (öznitelikler, title vb. hariç). Kardeş öğeler
  // arasında boşluk yoksa "Müdürlük" + "8 kişi" tek sözcük olur ("Müdürlük8").
  const visible = decode(html.replace(/<[^>]*>/g, ''));
  return { name, visible };
}

/** axe-core curateTokens ile aynı: NFKD, parantez içi atılır, harf/rakam dışı boşluk, küçük harf. */
function tokens(s: string): string[] {
  let x = s.toLowerCase().normalize('NFKD');
  for (let prev = ''; prev !== x;) { prev = x; x = x.replace(/\([^()]*\)/g, ''); }
  return x.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
}
function labelInName(visible: string, name: string): boolean {
  const v = tokens(visible);
  const n = tokens(name);
  if (!v.length) return true;
  for (let i = 0; i + v.length <= n.length; i++) if (v.every((w, j) => n[i + j] === w)) return true;
  return false;
}

const group = (o: Partial<GroupCard> & Pick<GroupCard, 'kind' | 'name'>): GroupCard => ({
  description: '', headcount: 6, monthlyAvg: 1, annual: 1_181_234_567, served: [], head: null, departmentName: null, unitCount: null, tone: 2, ...o,
} as GroupCard);
const person = (o: Partial<PersonCard> = {}): PersonCard => ({
  kind: 'person', personId: 'p1', firstName: 'Kaan', lastName: 'Sezer', name: 'Kaan Sezer', title: 'Departman Müdürü', hasPhoto: false,
  monthlyAvg: 1, annual: 449_675_163, startDate: '2020-01-01', payrollHospital: 'GM', effort: [], specialCase: null, approximate: false,
  manager: null, departmentName: 'Bilgi Teknolojileri', unitName: null, tone: 2, ...o,
} as PersonCard);

const cases: [string, LaidOutNode, CardData, DiffMark | undefined][] = [
  ['kök', laid('root'), group({ kind: 'root', name: 'Genel Müdürlük', headcount: 200 }), undefined],
  ['departman (sorumlu, birim sayısı, gizli birimler)', laid('department', { departments: 0, units: 4, people: 1 }),
    group({ kind: 'department', name: 'Bilgi Teknolojileri', head: { name: 'Sevgi Güler', title: 'Departman Müdürü' }, unitCount: 2 }), undefined],
  ['boş departman', laid('department'), group({ kind: 'department', name: 'Kalite', headcount: 0, annual: 0, unitCount: 0 }), undefined],
  ['birim (sorumlusuz, senaryoda taşındı)', laid('unit'), group({ kind: 'unit', name: 'Özlük ve Bordro', headcount: 4 }), 'moved'],
  ['birim (maliyet yok)', laid('unit'), group({ kind: 'unit', name: 'Arşiv', annual: null }), 'added'],
  ['kişi (baş harf rozeti)', laid('person'), person(), undefined],
  ['kişi (eski yer)', laid('person'), person({ name: 'İlker Işık', firstName: 'İlker', lastName: 'Işık', title: 'Uzman' }), 'ghost'],
  ['kişi (kaldırıldı, gizli astlar)', laid('person', { departments: 0, units: 0, people: 3 }), person({ title: 'Takım Lideri' }), 'removed'],
];

describe('şema düğümü: erişilebilir ad görünen metni içerir (label in name)', () => {
  for (const [what, node, card, diff] of cases) {
    it(what, () => {
      const { name, visible } = render(node, card, diff);
      expect(tokens(visible).length, 'görünen metin var').toBeGreaterThan(0);
      expect(labelInName(visible, name), `görünen sözcükler adda sırayla: ${tokens(visible).length} sözcük`).toBe(true);
    });
  }

  it('ad bilgi kaybetmez: tür, tam yıllık maliyet, senaryo farkı ve gizli öğeler adda', () => {
    const dep = render(laid('department', { departments: 0, units: 4, people: 1 }), group({ kind: 'department', name: 'Bilgi Teknolojileri', unitCount: 2 }), 'moved').name;
    expect(dep).toContain('departman');
    expect(dep).toContain(`yıllık maliyet ${fmt.money(1_181_234_567)}`);
    expect(dep).toContain('senaryoda');
    expect(dep).toContain('Taşındı');
    expect(dep).toContain('gizli');
    expect(dep).toContain('4 birim · 1 kişi');
    const unit = render(laid('unit'), group({ kind: 'unit', name: 'Özlük ve Bordro' }), undefined).name;
    expect(unit).toContain('birim');
    const per = render(laid('person'), person(), 'ghost').name;
    expect(per).toContain('Kaan Sezer');
    expect(per).toContain('Departman Müdürü');
    expect(per).toContain(`yıllık maliyet ${fmt.money(449_675_163)}`);
    expect(per).toContain('taşınmadan önceki yeri');
  });
});
