-- BT bütçesi (OPEX/CAPEX). Tutarlar şifresiz bigint/bigint[] (planlama kararı 5): kuruş tamsayı, aylık diziler 12 elemanlı.
-- Sürüm satırları uygulama tarafından silinmez; hastane silinince (test/e2e sıfırlaması) hastaneye bağlı kalemler zincirleme gider.
create table budget_versions (
  id uuid primary key default gen_random_uuid(),
  year int not null,
  kind text not null check (kind in ('opex', 'capex')),
  label text not null default '',
  source_filename text not null default '',
  committed_by uuid references users(id) on delete set null,
  committed_at timestamptz not null default now(),
  is_current boolean not null default false,
  summary jsonb not null default '{}'::jsonb,
  snapshot jsonb not null default '[]'::jsonb
);
create unique index budget_versions_current_idx on budget_versions(year, kind) where is_current;

create table budget_fx_rates (
  version_id uuid not null references budget_versions(id) on delete cascade,
  currency text not null,
  month smallint not null check (month between 1 and 12),
  rate_micro bigint not null,
  primary key (version_id, currency, month)
);

create table budget_items (
  id uuid primary key default gen_random_uuid(),
  year int not null,
  kind text not null check (kind in ('opex', 'capex')),
  hospital_id uuid not null references hospitals(id) on delete cascade,
  sub_label text,
  sheet_group text not null default '',
  cost_center text not null default '',
  name text not null,
  tip1_source text not null default '',
  tip2_source text not null default '',
  vendor_source text,
  priority text,
  run_grow text,
  currency text not null default 'TRY',
  details jsonb not null default '{}'::jsonb,
  monthly_orig bigint[] not null check (cardinality(monthly_orig) = 12),
  monthly_computed bigint[] not null check (cardinality(monthly_computed) = 12),
  excel_monthly_try bigint[] check (excel_monthly_try is null or cardinality(excel_monthly_try) = 12),
  monthly_try bigint[] not null check (cardinality(monthly_try) = 12),
  amount_source text not null default 'computed' check (amount_source in ('computed', 'excel', 'manual', 'excluded')),
  manual jsonb,
  -- Karar R1: kararın verildiği sürüm (onayda yazılır; elle PUT sonrası null).
  amount_decided_version_id uuid references budget_versions(id) on delete set null,
  signature text not null default '',
  match_key text not null default '',
  tip1_override text,
  tip2_override text,
  vendor_override text,
  first_version_id uuid not null references budget_versions(id),
  last_version_id uuid not null references budget_versions(id),
  removed_in_version_id uuid references budget_versions(id)
);
create index budget_items_year_kind_idx on budget_items(year, kind) where removed_in_version_id is null;
create index budget_items_hospital_idx on budget_items(hospital_id);

create table budget_allocations (
  item_id uuid not null references budget_items(id) on delete cascade,
  hospital_id uuid not null references hospitals(id) on delete cascade,
  bp int not null check (bp between 1 and 10000),
  primary key (item_id, hospital_id)
);

create table budget_savings (
  item_id uuid primary key references budget_items(id) on delete cascade,
  mode text not null check (mode in ('amount', 'percent')),
  value bigint not null check (value > 0)
);

create table budget_vendor_aliases (
  year int not null,
  from_norm text not null,
  to_name text not null,
  primary key (year, from_norm)
);

create table budget_hospital_map (
  sheet_prefix_norm text primary key,
  sheet_prefix text not null,
  hospital_id uuid not null references hospitals(id) on delete cascade,
  sub_label text
);

create table budget_settings (
  year int primary key,
  raise_pct numeric(5, 2) not null default 0
);

-- payload: şifreli önizleme zarfı (Excel içe aktarmayla aynı); onay/vazgeç sonrası null.
create table budget_import_batches (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  status text not null default 'preview' check (status in ('preview', 'committed', 'discarded')),
  year int not null,
  kind text,
  filename text not null default '',
  base_version_id uuid,
  summary jsonb not null default '{}'::jsonb,
  payload jsonb
);
create index budget_import_batches_created_idx on budget_import_batches(created_at);

-- 007'deki kalıp: varsayılan yetkiler yeni tabloları kapsar; açıkça da verilir (rol yoksa 007 zaten onu açmıştır).
grant select, insert, update, delete on budget_versions, budget_fx_rates, budget_items, budget_allocations, budget_savings,
  budget_vendor_aliases, budget_hospital_map, budget_settings, budget_import_batches to org_sema_rw;
