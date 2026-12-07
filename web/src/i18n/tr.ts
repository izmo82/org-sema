// Arayüzün tek metin kaynağı. Bileşenlerde sabit metin yok; her metin buradan `t()` ile gelir.
// Anahtar biçimi: `alan.ad`. Değişkenler `{ad}` biçiminde yazılır.
export const tr = {
  'app.name': 'Organizasyon şeması',
  'app.longName': 'Organizasyon şeması ve kadro maliyeti',
  'app.loading': 'Yükleniyor…',
  'app.skipToContent': 'İçeriğe geç',

  // Gezinme
  'nav.label': 'Ana gezinme',
  'nav.sema': 'Şema',
  'nav.liste': 'Liste',
  'nav.hastaneler': 'Hastaneler',
  'nav.dagitim': 'Dağıtım',
  'nav.senaryolar': 'Senaryolar',
  'nav.yonetim': 'Yönetim',
  'nav.kullanicilar': 'Kullanıcılar',
  'nav.parametreler': 'Parametreler',
  'nav.iceAktar': 'İçe aktar',
  'nav.denetim': 'Denetim',

  // Sayfa başlıkları
  'page.sema': 'Organizasyon şeması',
  'page.liste': 'Personel listesi',
  'page.hastaneler': 'Hastane kadroları',
  'page.dagitim': 'Maliyet dağıtımı',
  'page.senaryolar': 'Senaryolar',
  'page.karsilastir': 'Senaryo karşılaştırma',
  'page.kullanicilar': 'Kullanıcılar',
  'page.parametreler': 'Bordro parametreleri',
  'page.iceAktar': 'Excel içe aktarma',
  'page.denetim': 'Denetim kaydı',
  'page.notFound': 'Sayfa bulunamadı',
  'page.notFoundBody': 'Aradığınız adres bu uygulamada yok. Soldaki menüden bir ekran seçin.',
  'page.backToChart': 'Şemaya dön',
  'page.placeholder': 'Bu ekran hazırlanıyor.',

  // Senaryo çubuğu (başlık bloğu)
  'scenarioBar.label': 'Çalışma bağlamı',
  'scenarioBar.live': 'Canlı yapı',
  'scenarioBar.liveHint': 'Onaylanmış güncel kadro. Değişiklikler senaryoda denenir.',
  'scenarioBar.scenario': 'Senaryo',
  'scenarioBar.revision': 'Sürüm {n}',
  'scenarioBar.readOnly': 'Salt okunur',
  'scenarioBar.scenarioValue': 'Senaryo: {name} · Sürüm {n}',
  'scenarioBar.scenarioHint': 'Bu değişiklikler canlı yapıda değil; onaylanınca uygulanır.',
  'scenarioBar.scopeLabel': 'Kapsam',
  'scenarioBar.scopeCount': '{hospitals} hastane · {people} kişi',
  'scenarioBar.actions': 'Ekran eylemleri',

  // Oturum
  'session.user': 'Oturum',
  'session.role.admin': 'Yönetici',
  'session.role.user': 'Kullanıcı',
  'session.logout': 'Çıkış yap',
  'session.loggingOut': 'Çıkış yapılıyor…',
  'session.expired': 'Oturumunuz sona erdi. Yeniden giriş yapın.',

  // Giriş sayfası
  'login.title': 'Organizasyon şeması ve kadro maliyeti',
  'login.lead': 'Departmanlar, birimler ve kişiler tek şemada. Bir değişikliğin maliyetini önce senaryoda görün, sonra onaylayın.',
  'login.microsoft': 'Microsoft ile giriş',
  'login.microsoftHint': 'Kurum hesabınızla giriş yapın.',
  'login.devTitle': 'Geliştirme girişi',
  'login.devHint': 'Yalnız yerel geliştirmede görünür. Kayıtlı ve etkin bir kullanıcının e-postası.',
  'login.email': 'E-posta',
  'login.devSubmit': 'E-postayla giriş',
  'login.devSubmitting': 'Giriş yapılıyor…',
  'login.error.yetkisiz': 'Bu Microsoft hesabının uygulamaya erişim yetkisi yok. Erişim için uygulama yöneticisine başvurun.',
  'login.error.giris': 'Giriş tamamlanamadı. Yeniden deneyin; sorun sürerse uygulama yöneticisine bildirin.',
  'login.error.entra_yok': 'Microsoft ile giriş bu ortamda yapılandırılmadı. Uygulama yöneticisine başvurun.',
  'login.diagramLabel': 'Genel Müdürlük, departmanlar ve birimlerden oluşan örnek yapı çizimi',
  'login.signIn': 'Giriş',
  'login.devUnknown': 'Bu e-postayla kayıtlı, etkin bir kullanıcı yok.',
  'login.devEmailInvalid': 'Geçerli bir e-posta adresi yazın.',
  'login.sheetLabel': 'Çizim',
  'login.sheetTitle': 'Örnek yapı',
  'login.scopeLabel': 'Kapsam',
  'login.scope': '3 departman, 6 birim',
  'login.d.root': 'Genel Müdürlük',
  'login.d.dept1': 'Bilgi Teknolojileri',
  'login.d.dept2': 'İnsan Kaynakları',
  'login.d.dept3': 'Hasta Hizmetleri',
  'login.d.unit1': 'Ağ ve Altyapı',
  'login.d.unit2': 'Uygulama Geliştirme',
  'login.d.unit3': 'Bordro',
  'login.d.unit4': 'İşe Alım',
  'login.d.unit5': 'Hasta Kabul',
  'login.d.unit6': 'Çağrı Merkezi',
  'login.d.n5': '5 kişi',
  'login.d.n6': '6 kişi',
  'login.d.n7': '7 kişi',
  'login.d.n9': '9 kişi',
  'login.d.n12': '12 kişi',
  'login.d.n14': '14 kişi',

  // Genel düğmeler
  'action.close': 'Kapat',
  'action.cancel': 'Vazgeç',
  'action.confirm': 'Onayla',
  'action.retry': 'Yeniden dene',
  'action.dismiss': 'Bildirimi kapat',

  // Bildirimler
  'toast.region': 'Bildirimler',

  // Biçimleme
  'fmt.years': '{n} yıl',
  'fmt.months': '{n} ay',
  'fmt.yearsMonths': '{y} yıl {m} ay',
  'fmt.tenureUnderMonth': '1 aydan az',
  'fmt.tenureNotStarted': 'Henüz başlamadı',
  'fmt.empty': '—',
  'fmt.annualCost': 'Yıllık maliyet (12 ay)',
  'fmt.monthlyCost': 'Aylık maliyet',

  // Sunucu hata kodları (yanıt gövdesi `{ error: kod }`). Ham kod asla gösterilmez.
  'err.generic': 'Beklenmeyen bir sorun oluştu. Yeniden deneyin; sürerse uygulama yöneticisine bildirin.',
  'err.network': 'Sunucuya ulaşılamadı. Bağlantınızı denetleyip yeniden deneyin.',
  'err.internal': 'Sunucuda bir hata oluştu. Yeniden deneyin; sürerse uygulama yöneticisine hata kimliğini bildirin.',
  'err.bad_request': 'İstek geçersiz. Sayfayı yenileyip yeniden deneyin.',
  'err.validation': 'Girilen bilgiler geçersiz. İşaretli alanları düzeltin.',
  'err.method_not_allowed': 'Bu işlem bu adreste yapılamaz.',
  'err.payload_too_large': 'Gönderilen dosya ya da veri çok büyük.',
  'err.unsupported_media_type': 'Gönderilen içerik türü desteklenmiyor.',
  'err.unauthorized': 'Oturumunuz yok ya da sona erdi. Yeniden giriş yapın.',
  'err.forbidden': 'Bu işlem için yetkiniz yok.',
  'err.csrf': 'Güvenlik denetimi başarısız oldu. Sayfayı yenileyip yeniden deneyin.',
  'err.not_found': 'Kayıt bulunamadı. Silinmiş ya da taşınmış olabilir.',
  'err.rate_limited': 'Çok sık istek gönderildi. Bir dakika bekleyip yeniden deneyin.',
  'err.auth_failed': 'Giriş tamamlanamadı. Yeniden deneyin.',
  'err.entra_not_configured': 'Microsoft girişi bu ortamda yapılandırılmamış. Uygulama yöneticisine başvurun.',
  'err.entra_unavailable': 'Microsoft giriş hizmetine şu an ulaşılamıyor. Biraz sonra yeniden deneyin.',
  'err.invalidId': 'Geçersiz kayıt kimliği.',
  'err.invalidState': 'Yapı tutarsız olduğu için işlem yapılamadı. Senaryodaki hatalı adımları düzeltin.',
  'err.invalidTarget': 'Seçilen hedefe taşınamaz. Başka bir birim, departman ya da yönetici seçin.',
  'err.effortSum': 'Efor dağılımının toplamı tam %100 olmalı.',
  'err.inactive': 'Bu kişi ayrılmış (pasif). Pasif kişi üzerinde işlem yapılamaz.',
  'err.duplicate': 'Bu kayıt zaten var. Aynı ad ya da kod ikinci kez kullanılamaz.',
  'err.duplicateEmail': 'Bu e-posta adresiyle kayıtlı bir kullanıcı zaten var.',
  'err.employeeNoTaken': 'Bu sicil numarası ayrılmış bir çalışana ait. Kişiyi yeniden işe almak için Excel içe aktarmayı kullanın; içe aktarma kaydı yeniden etkinleştirir.',
  'err.lastAdmin': 'Son yönetici kaldırılamaz ya da rolü değiştirilemez. Önce başka bir yönetici atayın.',
  'err.noPayrollParams': 'Bu yıl için bordro parametresi tanımlı değil. Önce Parametreler ekranından yılı ekleyin.',
  'err.unknownParamsYear': 'Seçilen yıl için bordro parametresi yok.',
  'err.yearMismatch': 'Parametre yılı, düzenlenen yılla eşleşmiyor.',
  'err.scenarioArchived': 'Senaryo arşivlenmiş; değiştirilemez.',
  'err.scenarioClosed': 'Senaryo onaylanmış ya da kapatılmış; değiştirilemez.',
  'err.staleRevision': 'Senaryo bu arada başka bir oturumda değişti. Güncel hâli yüklendi; değişikliğinizi yeniden yapın.',
  'err.stale': 'Canlı yapı bu arada değişti. Önizlemeyi yenileyip yeniden deneyin.',
  'err.conflicts': 'Senaryo canlı yapıyla çakışıyor. Çakışan adımları düzeltip yeniden onaylayın.',
  'err.fileRequired': 'Bir dosya seçin.',
  'err.multipartRequired': 'Dosya yükleme biçimi geçersiz. Dosyayı yeniden seçin.',
  'err.invalidFile': 'Dosya okunamadı. Şablondan oluşturulmuş bir .xlsx dosyası yükleyin.',
  'err.invalidImage': 'Fotoğraf okunamadı. JPEG ya da PNG biçiminde bir görsel seçin.',
  'err.hasErrors': 'Dosyada hatalı satırlar var. Hata raporundaki satırları düzeltip yeniden yükleyin.',
  'err.batchClosed': 'Bu içe aktarma zaten tamamlanmış ya da iptal edilmiş.',
  'err.batchExpired': 'İçe aktarma önizlemesinin süresi doldu (24 saat). Dosyayı yeniden yükleyin.',

  // Senaryo işlem hataları (OpError) ve uyarıları
  'opErr.generic': 'Bu adım uygulanamadı.',
  'opErr.notFound': 'Adımın değiştirdiği kayıt artık yok.',
  'opErr.cycle': 'Bu taşıma döngü oluşturur: kişi kendi altındaki birine bağlanamaz.',
  'opErr.invalidTarget': 'Hedef geçersiz: bu öğe oraya taşınamaz.',
  'opErr.effortSum': 'Efor dağılımının toplamı tam %100 olmalı.',
  'opErr.inactive': 'Kişi ayrılmış (pasif); bu adım uygulanamaz.',
  'opErr.duplicate': 'Aynı ad, kod ya da sicil ikinci kez kullanılamaz.',
  'opErr.employeeNoTaken': 'Sicil numarası ayrılmış bir çalışana ait. Yeniden işe alma Excel içe aktarmayla yapılır.',
  'opWarn.effortKept': 'Efor dağılımı korunuyor: elle girilmiş dağılım yeni hastaneye taşınmadı.',

  // Excel satır hataları
  'importErr.required': 'Zorunlu alan boş.',
  'importErr.format': 'Değer biçimi geçersiz.',
  'importErr.unknownRef': 'Başvurulan kayıt bulunamadı.',
  'importErr.duplicate': 'Aynı değer dosyada birden çok kez geçiyor.',
  'importErr.effortSum': 'Efor toplamı tam %100 olmalı.',
  'importErr.cycle': 'Yönetici bağları döngü oluşturuyor.',
} as const;

export type TrKey = keyof typeof tr;

/** Sözlükten metin; `{ad}` yer tutucularını `vars` ile doldurur. */
export function t(key: TrKey, vars?: Record<string, string | number>): string {
  const s: string = tr[key];
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** Dinamik anahtar (ör. sunucu hata kodu) sözlükte var mı. */
export function hasKey(key: string): key is TrKey {
  return Object.prototype.hasOwnProperty.call(tr, key);
}
