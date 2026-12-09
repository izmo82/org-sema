-- ARGE süresi (kullanıcı kararı 2026-12-09): kişinin ARGE'ye ayırdığı zaman payı, baz puan (%100 = 10000). Eski/yeni satır varsayılanı 0.
alter table people add column rd_bp integer not null default 0 check (rd_bp between 0 and 10000);
