-- Excel içe aktarma önizlemeleri. payload maaş içerir: commit/discard sonrası null'lanır;
-- 24 saatten eski önizlemeler her preview çağrısında silinir (uygulama katmanı).
create table import_batches (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  status text not null default 'preview' check (status in ('preview', 'committed', 'discarded')),
  summary jsonb not null default '{}'::jsonb,
  payload jsonb
);
create index import_batches_created_idx on import_batches(created_at);
