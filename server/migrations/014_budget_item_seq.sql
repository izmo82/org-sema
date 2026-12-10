-- Bütçe kalemleri için kararlı kaynak sırası: kalemler onayda dosya sırasıyla eklenir, `seq` ekleme sırasını korur.
-- Yeniden yüklemede birebir aynı satırlar (ikizler) bu sıraya göre bire bir eşleşir (planReimport).
-- Mevcut satırlar için değer, tablodaki fiziksel (ekleme) sırasına göre atanır.
alter table budget_items add column seq bigint generated always as identity;
