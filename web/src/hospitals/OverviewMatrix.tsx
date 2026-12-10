// Hastane özeti matrisi: satır kadro yeri, sütun hizmet verilen hastane; hücre yıllık maliyet payı (12 ay). Bütün
// hastaneler filtresiz görünür. Satır/sütun başlıkları ve hücreler düğmedir: tıklama efor tablosunu süzer (aria-pressed).
// Senaryoda canlıya göre fark ikinci satırda (+ bordo artış, − yeşil azalış; metinle de söylenir). Bordro parametresi
// yoksa tutar yerine "—". Tutarlar kuruş tamsayıdan fmt ile; hiçbiri URL'ye ya da depoya yazılmaz.
// ARGE oranı girilmiş kuruluşta altta "ARGE payı" satırı: hizmet verilen hastane başına efora göre bölünmüş ARGE maliyeti
// (hücre/satır/sütun tutarları değişmez; süzme düğmesi değildir).
// Senaryoda maliyeti sıfırlanan (çıkış) kişi varsa en altta "Sıfırlanan maliyet" satırı: hastane başına özgün tutar, toplam ve
// kaç kişi; toplamlara dahil değildir. Kimse sıfırlanmadıysa satır yok.
import type { Id } from '@os/domain';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { signedCompact } from '../scenario/DiffStrip.tsx';
import { cellKey, type OverviewDelta, type OverviewMatrix as Matrix, type OverviewPick, type Tally } from './overview.ts';

const money = (a: number | null) => (a === null ? t('fmt.empty') : fmt.money(a));
const people = (n: number) => t('summary.people', { n: fmt.count(n) });

function Delta({ d }: { d: number | undefined }) {
  if (d === undefined || d === 0) return null;
  return (
    <span className={d > 0 ? 'delta delta--up sum-cell__delta' : 'delta delta--down sum-cell__delta'}>
      {signedCompact(d)}
    </span>
  );
}

const deltaText = (d: number | undefined) =>
  d === undefined || d === 0 ? '' : `, ${t('summary.deltaLabel', { amount: signedCompact(d), dir: t(d > 0 ? 'diff.dir.up' : 'diff.dir.down') })}`;

function Amount({ tally, d }: { tally: Tally; d: number | undefined }) {
  const zero = tally.annual === 0 && tally.people === 0;
  return (
    <>
      <span className={zero ? 'sum-cell__value is-zero' : 'sum-cell__value'}>
        {zero ? t('fmt.empty') : tally.annual === null ? t('fmt.empty') : fmt.moneyCompact(tally.annual)}
      </span>
      <Delta d={d} />
    </>
  );
}

function RdAmount({ v }: { v: number | null }) {
  const zero = v === null || v === 0;
  return <span className={zero ? 'sum-cell__value is-zero' : 'sum-cell__value'}>{zero ? t('fmt.empty') : fmt.moneyCompact(v)}</span>;
}

const samePick = (a: OverviewPick, b: OverviewPick) => JSON.stringify(a) === JSON.stringify(b);

export function OverviewMatrix({ m, delta, pick, onPick }: {
  m: Matrix;
  delta: OverviewDelta | null;
  pick: OverviewPick;
  onPick: (p: OverviewPick) => void;
}) {
  const toggle = (p: OverviewPick) => onPick(samePick(p, pick) ? null : p);
  const rowPick = (id: Id): OverviewPick => ({ kind: 'row', payrollId: id });
  const colPick = (id: Id): OverviewPick => ({ kind: 'col', servedId: id });
  const cellPick = (r: Id, c: Id): OverviewPick => ({ kind: 'cell', payrollId: r, servedId: c });
  const tip = (tally: Tally) => (tally.annual === null ? undefined : fmt.money(tally.annual));

  return (
    <div className="table-scroll sum-matrix-scroll" role="region" aria-label={t('summary.matrixRegion')} tabIndex={0}>
      <table className="table sum-matrix">
        <caption className="sr-only">{t('summary.matrixCaption')}</caption>
        <thead>
          <tr>
            <th scope="col" className="sum-matrix__corner">
              <span className="sum-matrix__axis">{t('summary.rowHead')}</span>
              <span className="sum-matrix__axis sum-matrix__axis--col">{t('summary.colHead')} →</span>
            </th>
            {m.hospitals.map((h) => {
              const tally = m.col.get(h.id)!;
              const p = colPick(h.id);
              return (
                <th key={h.id} scope="col" className="num sum-matrix__col">
                  <button
                    type="button"
                    className="sum-head"
                    aria-pressed={samePick(p, pick)}
                    title={h.name}
                    onClick={() => toggle(p)}
                  >
                    {/* Erişilebilir ad görünen metinle başlar (axe label-content-name-mismatch); ek bilgi yalnız ekran okuyucuya */}
                    <span className="sum-head__code">{h.code}</span>
                    <span className="sr-only">{' '}{h.name !== h.code ? t('summary.nameSr', { name: h.name }) + ' ' : ''}{t('summary.colSr', { money: money(tally.annual) })}{' '}</span>
                    <span className="sum-head__meta">{people(tally.people)}</span>
                    <span className="sr-only">{deltaText(delta?.col.get(h.id))}</span>
                  </button>
                </th>
              );
            })}
            <th scope="col" className="num sum-matrix__total">{t('summary.rowTotal')}</th>
          </tr>
        </thead>
        <tbody>
          {m.hospitals.map((r) => {
            const rowTally = m.row.get(r.id)!;
            const rp = rowPick(r.id);
            return (
              <tr key={r.id}>
                <th scope="row" className="sum-matrix__row">
                  <button
                    type="button"
                    className="sum-head sum-head--row"
                    aria-pressed={samePick(rp, pick)}
                    onClick={() => toggle(rp)}
                  >
                    <span className="sum-head__code">{r.code}</span>
                    {r.name !== r.code && <>{' '}<span className="sum-head__name">{r.name}</span></>}
                    <span className="sr-only">{' '}{t('summary.rowSr', { money: money(rowTally.annual) })}{' '}</span>
                    <span className="sum-head__meta">{rowTally.people === 0 ? t('summary.noStaff') : people(rowTally.people)}</span>
                    <span className="sr-only">{deltaText(delta?.row.get(r.id))}</span>
                  </button>
                </th>
                {m.hospitals.map((c) => {
                  const tally = m.cells.get(cellKey(r.id, c.id))!;
                  const d = delta?.cells.get(cellKey(r.id, c.id));
                  const p = cellPick(r.id, c.id);
                  const empty = tally.people === 0 && !d;
                  return (
                    <td key={c.id} className={r.id === c.id ? 'num sum-cell is-diag' : 'num sum-cell'}>
                      {empty ? (
                        <span className="sum-cell__value is-zero" aria-hidden="true">{t('fmt.empty')}</span>
                      ) : (
                        <button
                          type="button"
                          className="sum-cell__btn"
                          aria-pressed={samePick(p, pick)}
                          title={tip(tally)}
                          onClick={() => toggle(p)}
                        >
                          {/* Ad içerikten: görünen tutar adın içinde (axe label-content-name-mismatch); fark bir kez okunur */}
                          <span className="sr-only">{t('summary.cellLabel', { row: r.name, col: c.name })}{' '}</span>
                          <span className="sum-cell__value">{tally.annual === null ? t('fmt.empty') : fmt.moneyCompact(tally.annual)}</span>
                          <span className="sr-only">{' '}{t('summary.cellRest', { money: money(tally.annual), people: people(tally.people) })}{deltaText(d)}</span>
                          <span aria-hidden="true"><Delta d={d} /></span>
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="num sum-cell sum-matrix__total" title={tip(rowTally)}>
                  <Amount tally={rowTally} d={delta?.row.get(r.id)} />
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="sum-matrix__row sum-matrix__total">{t('summary.colTotal')}</th>
            {m.hospitals.map((c) => {
              const tally = m.col.get(c.id)!;
              return (
                <td key={c.id} className="num sum-cell sum-matrix__total" title={tip(tally)}>
                  <Amount tally={tally} d={delta?.col.get(c.id)} />
                </td>
              );
            })}
            <td className="num sum-cell sum-matrix__grand" title={tip(m.total)}>
              <span className="sr-only">{t('summary.grandTotal')}: </span>
              <Amount tally={m.total} d={delta?.total} />
            </td>
          </tr>
          {m.rdBp > 0 && (
            <tr className="sum-matrix__rd">
              <th
                scope="row"
                className="sum-matrix__row sum-matrix__total"
                title={m.rdHospitalId === null ? t('rd.hospitalColHint') : t('summary.rdRowHintRd', { name: m.hospitals.find((h) => h.id === m.rdHospitalId)?.name ?? '' })}
              >
                {t('rd.hospitalCol')}
              </th>
              {m.hospitals.map((c) => {
                const v = m.rd.get(c.id) ?? null;
                return (
                  <td key={c.id} className="num sum-cell sum-matrix__total" title={v === null ? undefined : fmt.money(v)}>
                    <RdAmount v={v} />
                  </td>
                );
              })}
              <td className="num sum-cell sum-matrix__grand" title={m.rdTotal === null ? undefined : fmt.money(m.rdTotal)}>
                <RdAmount v={m.rdTotal} />
              </td>
            </tr>
          )}
          {m.zeroed && (
            <tr className="sum-matrix__zeroed">
              <th scope="row" className="sum-matrix__row sum-matrix__total" title={t('costZero.rowHint')}>
                {t('costZero.row')}
                <span className="sum-matrix__sub">{people(m.zeroed.people)}</span>
              </th>
              {m.hospitals.map((c) => {
                const v = m.zeroed!.byHospital.get(c.id) ?? 0;
                return (
                  <td key={c.id} className="num sum-cell sum-matrix__total" title={v === 0 ? undefined : fmt.money(v)}>
                    <RdAmount v={v} />
                  </td>
                );
              })}
              <td className="num sum-cell sum-matrix__grand" title={fmt.money(m.zeroed.total)}>
                <RdAmount v={m.zeroed.total} />
              </td>
            </tr>
          )}
        </tfoot>
      </table>
    </div>
  );
}
