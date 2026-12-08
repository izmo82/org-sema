-- Bordro parametresi satır sürümü: PUT okuduğu sürümü `x-params-revision` başlığıyla gönderir; eşleşmezse 409 paramsStale
-- (başka oturumda kaydedilmiş değerlerin üzerine sessizce yazılmaz). Her kayıtta bir artar.
alter table payroll_params add column revision int not null default 1;
