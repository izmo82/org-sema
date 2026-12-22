-- Elle dağıtım kuralı (2026-12-22; docs/superpowers/specs/2026-12-22-elle-dagitim-design.md): dağıtıcı hastanenin
-- dağıtılan (ARGE dışı) payının hedef hastanelere baz puanları. Senaryo onayıyla yazılır (persistStateDiff).
-- Bilerek yabancı anahtar yok (019 leave_balances gibi): yedekten geri yükleme hospitals'ı silip yeniden yazar; tabloyu
-- içermeyen eski bir yedekte kural korunur (KEEP_IF_ABSENT). Bilinmeyen hastaneye başvuran ya da Σ ≠ 10000 olan kural
-- okunurken yok sayılır (loadLive).
create table hospital_manual_split (
  distributor_id uuid not null,
  target_hospital_id uuid not null,
  bp int not null check (bp between 1 and 10000),
  primary key (distributor_id, target_hospital_id),
  check (distributor_id <> target_hospital_id)
);

grant select, insert, update, delete on hospital_manual_split to org_sema_rw;
