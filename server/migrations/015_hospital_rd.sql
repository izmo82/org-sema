-- ARGE hastanesi (kullanıcı kararı 2026-12-10): kişilerin ARGE payı bu hastaneye yazılır (ör. Teknopark).
-- En çok bir hastanede açık; varsayılan kapalı (eski davranış: ARGE payı efora göre bölünür).
alter table hospitals add column is_rd boolean not null default false;
create unique index hospitals_one_rd on hospitals ((true)) where is_rd;
