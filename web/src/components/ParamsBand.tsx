// Doğrulanmamış bordro parametresi bandı: maliyet ekranlarının (şema, liste, hastaneler, dağıtım) en üstünde, ekranın
// maliyet için kullandığı yıl(lar)dan biri "doğrulandı" değilse görünür. Metin yılı söyler; yöneticide parametre
// ekranına bağlantı (yalnız yıl taşır, değer yok). Renk: --warning / --warning-tint (docs/DESIGN.md "Uyarı bandı").
import { Link } from 'react-router';
import { bandText, costYears, unverifiedYears } from '../admin/paramsBand.ts';
import { t } from '../i18n/tr.ts';
import { useScenario } from '../scenario/ScenarioContext.tsx';
import { useSession } from '../session.tsx';
import { Icon } from './Icon.tsx';

export function ParamsBand() {
  const { paramsRows, scenario } = useScenario();
  const { isAdmin } = useSession();
  const years = unverifiedYears(paramsRows, costYears(paramsRows, scenario));
  if (years.length === 0) return null;
  return (
    <div className="params-band" role="status">
      <Icon name="alert" className="params-band__icon" />
      <p className="params-band__text">{bandText(years)}</p>
      {isAdmin && (
        <Link className="params-band__link" to={{ pathname: '/yonetim/parametreler', search: `?yil=${years[0]}` }}>
          {t('paramsBand.link')}
          <Icon name="arrowRight" size={16} />
        </Link>
      )}
    </div>
  );
}
