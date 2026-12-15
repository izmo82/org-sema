-- Kalan izin günü (2026-12-15; docs/superpowers/specs/2026-12-15-izin-girisi-design.md): kişi başına tek satır, "tarih
-- itibarıyla". Çıkış hakları ekranı girilen günü varsayımın yerine kullanır. Yarım gün adımlı, 0–365.
-- Bilerek yabancı anahtar yok: yedekten geri yükleme people'ı silip yeniden yazar; cascade, tabloyu içermeyen eski bir
-- yedekte kalan günleri sessizce silerdi. Okuma people ile birleşir, yazma kişiyi doğrular.
-- updated_at milisaniyeye kırpılır: istemci satırı okuduğu değeri (ISO, ms) geri gönderir, satır bazında çakışma denetimi.
create table leave_balances (
  person_id uuid primary key,
  days numeric(5,1) not null check (days >= 0 and days <= 365 and days * 2 = trunc(days * 2)),
  as_of date not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default date_trunc('milliseconds', clock_timestamp())
);

grant select, insert, update, delete on leave_balances to org_sema_rw;
