-- Task 1.9, PR 1: preparation method, data type, "common" and "name checked" for the 76 foods that exist today.
-- Repeatable on purpose (the name matches *_reference_data_*.sql, which scripts/restore-backup.sh runs again after a
-- restore): a restore from an older backup puts the foods back through the older data migrations, with the defaults of
-- the new columns, and this file fills them in again. It only touches rows whose data_type is still empty, so it never
-- overwrites a value that a person or a later migration has set.
-- prep: written by hand from the old state in supabase/functions/photo-log/food-states.ts and the USDA description:
--   state raw -> raw (dry for rice, pasta, oats, buckwheat); cooked -> baked ("cooked, roasted" / "dry heat"),
--   pan_fried ("pan-broiled") or boiled (everything else cooked); asis -> asis; unknown -> unknown (canned tuna: processed).
-- All 76 are in the AI list (common) and their Lithuanian names were checked by the owner (name_reviewed).

update public.reference_foods f
set prep = v.prep, data_type = v.data_type, common = true, name_reviewed = true
from (values
    ('171077', 'raw', 'sr_legacy'), -- Vištienos krūtinėlė, žalia
    ('171477', 'baked', 'sr_legacy'), -- Vištienos krūtinėlė, kepta orkaitėje
    ('173627', 'raw', 'sr_legacy'), -- Vištienos šlaunelė be odos, žalia
    ('172388', 'baked', 'sr_legacy'), -- Vištienos šlaunelė be odos, kepta orkaitėje
    ('171098', 'raw', 'sr_legacy'), -- Kalakutienos krūtinėlė, žalia
    ('171496', 'baked', 'sr_legacy'), -- Kalakutienos krūtinėlė, kepta orkaitėje
    ('174030', 'raw', 'sr_legacy'), -- Jautienos faršas (apie 10 % riebumo), žalias
    ('171793', 'pan_fried', 'sr_legacy'), -- Jautienos faršas (apie 10 % riebumo), keptas keptuvėje
    ('171819', 'raw', 'sr_legacy'), -- Jautienos kumpis, liesas, žalias
    ('167818', 'raw', 'sr_legacy'), -- Kiaulienos nugarinė, žalia
    ('168312', 'raw', 'sr_legacy'), -- Kiaulienos išpjova, žalia
    ('167849', 'raw', 'sr_legacy'), -- Kiaulienos sprandinė, žalia
    ('175167', 'raw', 'sr_legacy'), -- Lašiša (auginta), žalia
    ('175168', 'baked', 'sr_legacy'), -- Lašiša (auginta), kepta orkaitėje
    ('171955', 'raw', 'sr_legacy'), -- Menkė, žalia
    ('171956', 'baked', 'sr_legacy'), -- Menkė, kepta orkaitėje
    ('173709', 'processed', 'sr_legacy'), -- Tunas konservuotas (nusunktas)
    ('175116', 'raw', 'sr_legacy'), -- Silkė, žalia
    ('175179', 'raw', 'sr_legacy'), -- Krevetės, žalios
    ('175180', 'boiled', 'sr_legacy'), -- Krevetės, virtos
    ('171287', 'raw', 'sr_legacy'), -- Kiaušinis (visas), žalias
    ('173424', 'boiled', 'sr_legacy'), -- Kiaušinis, kietai virtas
    ('172183', 'raw', 'sr_legacy'), -- Kiaušinio baltymas, žalias
    ('171267', 'unknown', 'sr_legacy'), -- Pienas 2 % riebumo
    ('171304', 'unknown', 'sr_legacy'), -- Graikiškas jogurtas, natūralus, viso pieno
    ('170894', 'unknown', 'sr_legacy'), -- Graikiškas jogurtas, natūralus, be riebalų
    ('170845', 'unknown', 'sr_legacy'), -- Mocarela (viso pieno)
    ('173414', 'unknown', 'sr_legacy'), -- Čederio sūris
    ('171241', 'unknown', 'sr_legacy'), -- Goudos sūris (kietasis sūris)
    ('173430', 'unknown', 'sr_legacy'), -- Sviestas, nesūdytas
    ('171257', 'unknown', 'sr_legacy'), -- Grietinė (apie 19 % riebumo)
    ('173904', 'dry', 'sr_legacy'), -- Avižiniai dribsniai, sausi
    ('173905', 'boiled', 'sr_legacy'), -- Avižų košė, virta vandenyje
    ('170685', 'dry', 'sr_legacy'), -- Grikiai (skrudinti), sausi
    ('170686', 'boiled', 'sr_legacy'), -- Grikiai (skrudinti), virti
    ('168877', 'dry', 'sr_legacy'), -- Baltieji ryžiai (ilgagrūdžiai), sausi
    ('168878', 'boiled', 'sr_legacy'), -- Baltieji ryžiai (ilgagrūdžiai), virti
    ('169736', 'dry', 'sr_legacy'), -- Makaronai, sausi
    ('169737', 'boiled', 'sr_legacy'), -- Makaronai, virti
    ('170026', 'raw', 'sr_legacy'), -- Bulvės, žalios (su žieve)
    ('170440', 'boiled', 'sr_legacy'), -- Bulvės, virtos be žievės
    ('168482', 'raw', 'sr_legacy'), -- Saldžioji bulvė, žalia
    ('168484', 'boiled', 'sr_legacy'), -- Saldžioji bulvė, virta
    ('172688', 'unknown', 'sr_legacy'), -- Duona, viso grūdo (kvietinė)
    ('172421', 'boiled', 'sr_legacy'), -- Lęšiai, virti
    ('173757', 'boiled', 'sr_legacy'), -- Avinžirniai, virti
    ('173740', 'boiled', 'sr_legacy'), -- Pupelės raudonosios, virtos
    ('168409', 'asis', 'sr_legacy'), -- Agurkas (su žieve)
    ('170457', 'asis', 'sr_legacy'), -- Pomidoras
    ('170393', 'asis', 'sr_legacy'), -- Morka
    ('169975', 'asis', 'sr_legacy'), -- Kopūstas baltagūžis
    ('747447', 'raw', 'foundation'), -- Brokolis, žalias
    ('170108', 'asis', 'sr_legacy'), -- Paprika, raudona
    ('170000', 'asis', 'sr_legacy'), -- Svogūnas
    ('168462', 'asis', 'sr_legacy'), -- Špinatai, žali
    ('169249', 'asis', 'sr_legacy'), -- Salotos, lapinės (žalios)
    ('169145', 'raw', 'sr_legacy'), -- Burokėlis, žalias
    ('169291', 'raw', 'sr_legacy'), -- Cukinija
    ('169251', 'raw', 'sr_legacy'), -- Pievagrybiai, žali
    ('173944', 'asis', 'sr_legacy'), -- Bananas
    ('171688', 'asis', 'sr_legacy'), -- Obuolys (su žieve)
    ('169917', 'asis', 'sr_legacy'), -- Apelsinas
    ('169118', 'asis', 'sr_legacy'), -- Kriaušė
    ('174683', 'asis', 'sr_legacy'), -- Vynuogės
    ('171711', 'asis', 'sr_legacy'), -- Mėlynės
    ('167762', 'asis', 'sr_legacy'), -- Braškės
    ('171705', 'asis', 'sr_legacy'), -- Avokadas
    ('171413', 'unknown', 'sr_legacy'), -- Alyvuogių aliejus
    ('171025', 'unknown', 'sr_legacy'), -- Saulėgrąžų aliejus
    ('170567', 'unknown', 'sr_legacy'), -- Migdolai, neskrudinti
    ('170187', 'unknown', 'sr_legacy'), -- Graikiniai riešutai
    ('174266', 'unknown', 'sr_legacy'), -- Žemės riešutų sviestas
    ('169640', 'unknown', 'sr_legacy'), -- Medus
    ('169655', 'unknown', 'sr_legacy'), -- Cukrus, baltas
    ('170273', 'unknown', 'sr_legacy'), -- Juodasis šokoladas (70–85 % kakavos)
    ('171890', 'unknown', 'sr_legacy') -- Juoda kava (užplikyta)
) as v(source_id, prep, data_type)
where f.source = 'usda' and f.source_id = v.source_id and f.data_type is null;
