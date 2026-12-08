-- Ayrılışın sisteme girildiği gün (UTC). Saklama süresi max(left_at, left_recorded_at)'ten sayılır: çok eski bir ayrılış
-- tarihi girilen kişi kayıt anında silinebilir olmaz. Eski satırlarda null: süre left_at'ten sayılır (önceki davranış).
alter table people add column left_recorded_at date;
