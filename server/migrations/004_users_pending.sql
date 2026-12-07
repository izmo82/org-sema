-- Bekleyen kullanıcı kaydı: admin e-postayla ekler (oid henüz yok); ilk Entra girişinde
-- e-posta + kiracı (tid) eşleşirse oid bağlanır. (tid, oid) tekliği korunur; null oid'ler birden çok olabilir.
alter table users alter column entra_oid drop not null;
create unique index users_email_lower_idx on users (lower(email));

-- OIDC kod akışı durumu (state → nonce + PKCE doğrulayıcı). Tek kullanımlık, 10 dakika ömürlü.
-- Tarayıcıya ayrıca state çerezi verilir; dönüşte ikisi birlikte eşleşmelidir.
create table oidc_flows (
  state text primary key,
  nonce text not null,
  verifier text not null,
  expires_at timestamptz not null
);
create index oidc_flows_expires_idx on oidc_flows(expires_at);
