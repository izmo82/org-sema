-- Çıkış hakları parametreleri (2026-12-15; docs/superpowers/specs/2026-12-15-cikis-haklari-design.md): kıdem (1475 m.14),
-- ihbar (4857 m.17), yıllık izin ücreti (4857 m.53, m.59) kuralları ve kıdem tavanı, yıl başına. Bordro parametreleri
-- gibi: satır sürümü (PUT `x-params-revision`, eşleşmezse 409), yazan yönetici. 2026 satırı doğrulanmamış gelir
-- (server/src/seed.ts SEED_EXIT_PARAMS_2026 ile aynı; db testi denetler).
create table exit_params (
  year int primary key,
  params jsonb not null,
  revision int not null default 1,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on exit_params to org_sema_rw;

insert into exit_params(year, params) values (2026, $json$
{"year":2026,"severanceDaysPerYear":30,"severanceMinYears":1,"severanceCeilings":[{"from":"2026-01-01","amount":6494877},{"from":"2026-07-01","amount":7372987}],"noticeTiers":[{"minMonths":0,"weeks":2},{"minMonths":6,"weeks":4},{"minMonths":18,"weeks":6},{"minMonths":36,"weeks":8}],"leaveTiers":[{"minYears":1,"days":14},{"minYears":6,"days":20},{"minYears":15,"days":26}],"unusedLeaveYears":1,"verified":false,"sourceNote":"Kaynaklardan derlendi (erişim 2026-12-15); resmî metinle karşılaştırılınca \"Doğrulandı\" açılır.\nKıdem tazminatı 1475 s. Kanun m.14: https://www.mevzuat.gov.tr/mevzuatmetin/1.5.1475.pdf\nKıdem tavanı 01.07–31.12.2026 73.729,87 ₺ (önceki dönem 64.948,77 ₺); Hazine ve Maliye Bakanlığı genelgesi, ikincil kaynak: https://www.serafettinkaya.av.tr/kidem-tazminati-tavani-temmuz-2026/ · https://www.uzmanhukukdanismanlik.com/kidem-tazminati-tavani/\nİhbar süreleri 4857 s. İş Kanunu m.17, yıllık izin süreleri m.53, izin ücreti m.59: https://www.mevzuat.gov.tr/mevzuatmetin/1.5.4857.pdf\nÇSGB İş Kanunu sıkça sorulan sorular: https://www.csgb.gov.tr/sikca-sorulan-sorular/calisma-genel-mudurlugu/%C4%B1s-kanunu/\nVarsayım: kullanılmamış izin = son hizmet yılının hakkının tamamı (çarpan 1); yaş kuralı (18 altı / 50 üstü en az 20 gün) uygulanmaz."}
$json$::jsonb)
on conflict (year) do nothing;
