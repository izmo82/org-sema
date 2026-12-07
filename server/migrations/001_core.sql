-- Çekirdek şema: örgüt yapısı, kişiler, efor, kullanıcı/oturum, denetim, bordro parametreleri, ayarlar.
-- Para kuruş (tamsayı); net ücret sütunu uygulama düzeyinde AES-256-GCM ile şifreli (iv|tag|ct).

create table hospitals (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_distributor boolean not null default false,
  sort_order int not null default 0
);

create table departments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  accent text not null default '',
  head_person_id uuid
);

create table units (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  name text not null,
  description text not null default '',
  head_person_id uuid
);
create index units_department_idx on units(department_id);

create table people (
  id uuid primary key default gen_random_uuid(),
  employee_no text not null unique,
  first_name text not null,
  last_name text not null,
  title text not null default '',
  pay_type text not null check (pay_type in ('net', 'sgdp', 'gross', 'direct')),
  pay_amount_enc bytea not null,
  sgk_incentive boolean not null default false,
  special_case text,
  department_id uuid not null references departments(id),
  unit_id uuid references units(id),
  manager_id uuid references people(id) deferrable initially immediate,
  payroll_hospital_id uuid not null references hospitals(id),
  start_date date not null,
  has_photo boolean not null default false,
  active boolean not null default true,
  left_at date
);
create index people_department_idx on people(department_id);
create index people_unit_idx on people(unit_id);
create index people_manager_idx on people(manager_id);
create index people_payroll_hospital_idx on people(payroll_hospital_id);

-- Sorumlu kişi bağları: people tablosu oluştuktan sonra (döngüsel başvuru).
alter table departments add constraint departments_head_fk
  foreign key (head_person_id) references people(id) on delete set null deferrable initially immediate;
alter table units add constraint units_head_fk
  foreign key (head_person_id) references people(id) on delete set null deferrable initially immediate;

create table efforts (
  person_id uuid not null references people(id) on delete cascade,
  hospital_id uuid not null references hospitals(id),
  bp int not null check (bp between 1 and 10000),
  primary key (person_id, hospital_id)
);
create index efforts_hospital_idx on efforts(hospital_id);

-- Tek satır: canlı yapının sürüm numarası ve kök kutu adı.
create table org_meta (
  id smallint primary key default 1 check (id = 1),
  version int not null default 1,
  root_name text not null default 'Genel Müdürlük'
);
insert into org_meta(id, version, root_name) values (1, 1, 'Genel Müdürlük');

create table users (
  id uuid primary key default gen_random_uuid(),
  entra_tid text not null,
  entra_oid text not null,
  email text not null,
  display_name text not null default '',
  role text not null check (role in ('admin', 'user')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  unique (entra_tid, entra_oid)
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  csrf text not null,
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index sessions_user_idx on sessions(user_id);
create index sessions_expires_idx on sessions(expires_at);

create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id uuid references users(id) on delete set null,
  action text not null,
  resource_type text,
  resource_id text,
  detail jsonb not null default '{}'::jsonb
);
create index audit_log_at_idx on audit_log(at desc);

create table payroll_params (
  year int primary key,
  params jsonb not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table settings (
  key text primary key,
  value jsonb not null
);
