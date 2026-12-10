-- Kural A (kullanıcı kararı 2026-12-10): "hastaneler toplamı ve arge efor toplamının 100 olması lazım".
-- Her kişide Σ hastane eforu (bp) + rd_bp = 10000. Eski veride ARGE'si > 0 olup eforu tam 10000 olan kişilerin eforu
-- 10000 − rd_bp'ye orantılı ölçeklenir: en büyük kalan; eşit kalanda hastane sırası (sort_order, code, id) önce gelen
-- kazanır (alan katmanındaki scaleEffortForRd ile aynı); sıfır paylar silinir; rd_bp 10000 ise efor tümüyle silinir.
-- Kurala zaten uyan (eforu 10000 olmayan) ve ARGE'si 0 olan kişilere dokunulmaz: yeniden çalıştırmak güvenlidir.
-- Bir kişi değiştiyse canlı sürüm bir kez artar (açık senaryolar ve önbellekler yeni canlıyı görür).
with target as (
  select p.id as person_id, p.rd_bp
    from people p
    join efforts e on e.person_id = p.id
   where p.rd_bp > 0
   group by p.id, p.rd_bp
  having sum(e.bp) = 10000
),
shares as (
  select e.person_id, e.hospital_id, h.sort_order, h.code, t.rd_bp,
         (e.bp::bigint * (10000 - t.rd_bp)) / 10000 as floor_bp,
         (e.bp::bigint * (10000 - t.rd_bp)) % 10000 as rem
    from efforts e
    join target t on t.person_id = e.person_id
    join hospitals h on h.id = e.hospital_id
),
ranked as (
  select s.*,
         row_number() over (partition by s.person_id order by s.rem desc, s.sort_order, s.code, s.hospital_id) as rn,
         (10000 - s.rd_bp) - sum(s.floor_bp) over (partition by s.person_id) as leftover
    from shares s
),
scaled as (
  select person_id, hospital_id, (floor_bp + case when rn <= leftover then 1 else 0 end)::int as bp
    from ranked
),
upd as (
  update efforts e set bp = s.bp
    from scaled s
   where e.person_id = s.person_id and e.hospital_id = s.hospital_id and s.bp > 0
  returning 1
),
del as (
  delete from efforts e
   using scaled s
   where e.person_id = s.person_id and e.hospital_id = s.hospital_id and s.bp = 0
  returning 1
)
update org_meta set version = version + 1
 where id = 1 and exists (select 1 from scaled);
