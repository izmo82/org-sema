-- Senaryolar: canlı yapının sürümü + sıralı işlem günlüğü (kopya veri yok).
create table scenarios (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  base_version int not null,
  raise_pct numeric(5, 2) not null default 0,
  params_year int not null,
  revision int not null default 0,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  approved_by uuid references users(id) on delete set null,
  approved_at timestamptz
);
create index scenarios_status_idx on scenarios(status);

create table scenario_ops (
  id uuid primary key default gen_random_uuid(),
  scenario_id uuid not null references scenarios(id) on delete cascade,
  seq int not null,
  body jsonb not null,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (scenario_id, seq)
);
