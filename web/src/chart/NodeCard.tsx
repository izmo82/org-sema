// Bilgi kartı içeriği (HoverCard içinde). Veri nodeCardData'dan (summarize/costPeople ile birebir); para fmt ile.
import type { ReactNode } from 'react';
import { CountUp } from '../components/CountUp.tsx';
import { Icon, type IconName } from '../components/Icon.tsx';
import { fmt, fte, rdPct } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { CardData, GroupCard, PersonCard } from './cardData.ts';
import { PersonAvatar } from './ChartNode.tsx';

const money = (v: number) => fmt.money(v);
const EMPTY = () => t('fmt.empty');

/** Yatay yığılı çubuk: paylar baz puan (toplam 10000); renk tek başına anlam taşımaz, yanında liste var. */
function ShareBar({ parts }: { parts: { id: string; bp: number }[] }) {
  return (
    <span className="share-bar" aria-hidden="true">
      {parts.map((p, i) => (
        <span key={p.id} className={`share-bar__seg share-bar__seg--${Math.min(i, 4)}`} style={{ flexGrow: p.bp }} />
      ))}
    </span>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ncard__stat">
      <dt>{label}</dt>
      <dd className="num">{children}</dd>
    </div>
  );
}

function GroupContent({ c }: { c: GroupCard }) {
  const kind = c.kind === 'department' ? t('chart.department') : c.kind === 'unit' ? t('chart.unit') : null;
  return (
    <>
      <div className="ncard__head">
        {kind && <span className="ncard__kind">{c.kind === 'unit' && c.departmentName ? `${c.departmentName} · ${kind}` : kind}</span>}
        <strong className="ncard__title">{c.name}</strong>
      </div>
      {c.description && <p className="ncard__desc">{c.description}</p>}
      {c.headcount === 0 && <p className="ncard__empty">{t('chart.noPeople')}</p>}
      <dl className="ncard__stats">
        <Stat label={t('chart.headcount')}>{c.headcount}</Stat>
        <Stat label={t('chart.monthlyAvg')}>{c.monthlyAvg === null ? EMPTY() : <CountUp value={c.monthlyAvg} format={money} />}</Stat>
        <Stat label={t('fmt.annualCost')}>{c.annual === null ? EMPTY() : <CountUp value={c.annual} format={money} />}</Stat>
      </dl>
      {/* ARGE (ayrı oran; efor ve maliyetler değişmez): yalnız grupta ARGE payı varken */}
      {c.rdBp > 0 && (
        <dl className="ncard__stats ncard__stats--rd">
          <Stat label={t('rd.groupFte')}>{fte(c.rdBp)}</Stat>
          <Stat label={t('rd.colCost')}>{c.rdAnnual === null ? EMPTY() : <CountUp value={c.rdAnnual} format={money} />}</Stat>
        </dl>
      )}
      {c.headcount > 0 && (
        <div className="ncard__section">
          <p className="ncard__label">{t('chart.served')}</p>
          {c.served.length > 0 ? (
            <>
              <ShareBar parts={c.served.map((h) => ({ id: h.hospitalId, bp: h.share }))} />
              <ul className="ncard__list">
                {c.served.map((h, i) => (
                  <li key={h.hospitalId}>
                    <span className={`share-dot share-bar__seg--${Math.min(i, 4)}`} aria-hidden="true" />
                    <span className="ncard__list-name">{h.name}</span>
                    <span className="num">{fmt.pct(h.share)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="ncard__muted">{c.annual === null ? EMPTY() : t('chart.servedNone')}</p>
          )}
        </div>
      )}
      {c.kind !== 'root' && (
        <p className="ncard__row">
          <span className="ncard__label">{t('chart.head')}</span>
          <span>{c.head ? `${c.head.name} · ${c.head.title}` : t('chart.headNone')}</span>
        </p>
      )}
    </>
  );
}

function PersonContent({ c }: { c: PersonCard }) {
  return (
    <>
      <div className="ncard__person">
        <PersonAvatar personId={c.personId} firstName={c.firstName} lastName={c.lastName} hasPhoto={c.hasPhoto} tone={c.tone} size="lg" />
        <div className="ncard__head">
          <strong className="ncard__title">{c.name}</strong>
          <span className="ncard__sub">{c.title}</span>
        </div>
      </div>
      {c.approximate && (
        <p className="ncard__special">
          <span className="tag tag--warn">{t('chart.approximate')}</span>
          <span>{t('chart.specialCase')}: {c.specialCase}</span>
        </p>
      )}
      <p className="ncard__label">{t('chart.employerCost')}</p>
      <dl className="ncard__stats ncard__stats--two">
        <Stat label={t('fmt.annualCost')}>{c.annual === null ? EMPTY() : money(c.annual)}</Stat>
        <Stat label={t('chart.monthlyAvg')}>{c.monthlyAvg === null ? EMPTY() : money(c.monthlyAvg)}</Stat>
      </dl>
      {/* ARGE satırı: oran %0 ise yok; maliyet görünmeyen yerde yalnız oran */}
      {c.rd && (
        <p className="ncard__rd num">
          {c.rd.annual === null
            ? t('rd.cardLineNoCost', { pct: rdPct(c.rd.bp) })
            : t('rd.cardLine', { pct: rdPct(c.rd.bp), cost: fmt.moneyCompact(c.rd.annual) })}
        </p>
      )}
      <dl className="ncard__facts">
        <div><dt>{t('chart.startDate')}</dt><dd>{c.startDate ? `${fmt.date(c.startDate)} · ${fmt.tenure(c.startDate)}` : t('chart.startDateUnknown')}</dd></div>
        <div><dt>{t('chart.payrollHospital')}</dt><dd>{c.payrollHospital}</dd></div>
        <div><dt>{c.unitName ? t('chart.unit') : t('chart.department')}</dt><dd>{c.unitName ? `${c.departmentName} · ${c.unitName}` : c.departmentName}</dd></div>
        {c.manager && (
          <div><dt>{t('chart.manager')}</dt><dd>{c.manager.outside ? t('chart.managerOutside', { name: c.manager.name }) : c.manager.name}</dd></div>
        )}
      </dl>
      {c.effort.length > 0 && (
        <div className="ncard__section">
          <p className="ncard__label">{t('chart.effort')}</p>
          <ShareBar parts={c.effort.map((e) => ({ id: e.hospitalId, bp: e.bp }))} />
          <ul className="ncard__list">
            {c.effort.map((e, i) => (
              <li key={e.hospitalId}>
                <span className={`share-dot share-bar__seg--${Math.min(i, 4)}`} aria-hidden="true" />
                <span className="ncard__list-name">{e.name}</span>
                <span className="num">{fmt.pct(e.bp)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** Kartın eylem düğmesi (yönetici, canlı: "Düzenle", "Kişi ekle"). */
export interface CardAction { key: string; label: string; icon: IconName; onActivate: () => void }

/**
 * `actions` verilirse (yönetici, canlı görünüm) kartın altında eylem düğmeleri çizilir; tıklama kartın "dokununca
 * kapan" davranışına gitmez. `branch` verilirse (dokunmatik, pointer: coarse) fare/klavye ipucu yerine sessiz bir "Dalı aç / kapat" düğmesi
 * çizilir; yoksa `toggleHint` ile ipucu metni.
 */
export function NodeCard({ data, toggleHint, branch, actions }: {
  data: CardData;
  toggleHint: boolean;
  branch?: { label: string; onActivate: () => void } | null;
  actions?: readonly CardAction[] | null;
}) {
  const tone = data.tone ? ` tone-${data.tone}` : '';
  return (
    <div className={`ncard ncard--${data.kind}${tone}`}>
      {data.kind === 'person' ? <PersonContent c={data} /> : <GroupContent c={data} />}
      {actions && actions.length > 0 && (
        <div className="ncard__actions">
          {actions.map((a) => (
            <button
              key={a.key}
              type="button"
              className="button button--secondary button--sm"
              onClick={(e) => { e.stopPropagation(); a.onActivate(); }}
            >
              <Icon name={a.icon} size={16} />{a.label}
            </button>
          ))}
        </div>
      )}
      {branch ? (
        <div className="ncard__branch">
          <button
            type="button"
            className="button button--secondary"
            onClick={(e) => { e.stopPropagation(); branch.onActivate(); }}
          >
            {branch.label}
          </button>
        </div>
      ) : toggleHint && <p className="ncard__hint">{t('chart.toggleHint')}</p>}
    </div>
  );
}
