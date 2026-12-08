-- İçe aktarma önizlemesinin bütün hataları (sayfa, satır, sütun, kod, ileti; tutar ya da ad yok): ekran en çok 500 satır
-- gösterir, "Hata raporunu indir" hepsini verir. Vazgeçilince null'lanır; 24 saatten eski önizlemelerle birlikte silinir.
alter table import_batches add column errors jsonb;
