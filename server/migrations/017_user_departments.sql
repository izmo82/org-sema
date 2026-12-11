-- Departman bazlı kullanıcı yetkisi (kullanıcı kararı 2026-12-11; docs/superpowers/specs/2026-12-11-departman-yetkisi-design.md).
-- Yalnız `user` rolüne uygulanır. Varsayılan tüm departmanlar: mevcut kullanıcılar bugünkü gibi her şeyi görür.
-- all_departments = false iken kullanıcı yalnız user_departments'taki departmanları görür (liste boşsa hiçbirini).
alter table users add column all_departments boolean not null default true;

create table user_departments (
  user_id uuid not null references users(id) on delete cascade,
  department_id uuid not null references departments(id) on delete cascade,
  primary key (user_id, department_id)
);
create index user_departments_department_idx on user_departments(department_id);

-- 007'deki kalıp: varsayılan yetkiler yeni tabloları kapsar; açıkça da verilir.
grant select, insert, update, delete on user_departments to org_sema_rw;
