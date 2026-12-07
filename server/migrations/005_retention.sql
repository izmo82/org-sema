-- Saklama: ayrılan kişinin kişisel alanları silindiğinde işaretlenir (iş yeniden çalıştığında atlanır).
alter table people add column purged_at timestamptz;
-- Senaryo listesi en yeni önce sıralanır.
create index scenarios_created_idx on scenarios(created_at desc);
