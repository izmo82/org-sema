-- İçe aktarma önizlemesinin alındığı canlı sürüm: onayda güncel sürümle karşılaştırılır (farklıysa 409 stale).
-- Eski satırlarda null: onaylanamaz (stale), yeniden önizleme gerekir.
alter table import_batches add column base_version int;
