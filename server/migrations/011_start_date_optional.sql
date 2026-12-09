-- İşe başlama tarihi bilinmeyebilir (kullanıcı kararı 2026-12-09): BT personel Excel'inde tarih sütunu yok; kişi kartında
-- "Bilinmiyor" görünür. Dolu tarih yine geçerli bir gün olmak zorundadır (uygulama doğrulaması).
alter table people alter column start_date drop not null;
