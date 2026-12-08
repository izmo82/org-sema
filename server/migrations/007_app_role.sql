-- En az yetkili uygulama rolü (THREAT_MODEL R1, I2). API bu rolün üyesi olan `org_sema_app` girişiyle bağlanır; migration ve
-- kurulum yönetici girişiyle (DATABASE-URL-MIGRATE) çalışır. Rol küme genelidir: yoksa açılır (geliştirme ve test
-- veritabanları aynı kümede olabilir), yetkiler her veritabanında ayrı verilir. Giriş yetkisi yok (NOLOGIN).
do $$
begin
  if not exists (select from pg_roles where rolname = 'org_sema_rw') then
    create role org_sema_rw nologin;
  end if;
end
$$;

grant usage on schema public to org_sema_rw;
grant select, insert, update, delete on all tables in schema public to org_sema_rw;
grant usage, select on all sequences in schema public to org_sema_rw;

-- Denetim kaydı yalnız eklenir ve okunur: uygulama ele geçirilse de geçmiş değiştirilemez, silinemez.
revoke update, delete, truncate on audit_log from org_sema_rw;
-- Migration kaydını yalnız yönetici yazar.
revoke insert, update, delete, truncate on schema_migrations from org_sema_rw;

-- Sonraki migration'ların (yönetici girişiyle) açacağı tablo ve diziler de role açık olur. Yeni bir yalnız-ekleme tablosu
-- açan migration, audit_log gibi UPDATE/DELETE yetkisini kendisi geri almalıdır.
alter default privileges in schema public grant select, insert, update, delete on tables to org_sema_rw;
alter default privileges in schema public grant usage, select on sequences to org_sema_rw;
