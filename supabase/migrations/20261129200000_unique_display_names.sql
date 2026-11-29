-- Display names become unique. name_key is the comparison form written by the backend
-- (lib/game/rules.ts nameKey): NFKC, Arabic marks removed, alef forms unified, upper case, single spaces.
-- Additive: the previous backend ignores the column. Apply before deploying backend 2026-11-29-names.
ALTER TABLE hikmah.profiles ADD COLUMN IF NOT EXISTS name_key text;

-- Existing names: one holder per name keeps it, verified accounts first, then the oldest.
-- Any other profile with the same name keeps its name for now with no key (it holds no claim),
-- and must choose a different one the next time it saves its profile. Nothing is renamed or merged.
UPDATE hikmah.profiles p SET name_key=k.key
FROM (
  SELECT id,key,row_number() OVER (PARTITION BY key ORDER BY (auth_user_id IS NULL),created_at,id) AS position
  FROM (
    SELECT id,auth_user_id,created_at,
      upper(btrim(regexp_replace(translate(regexp_replace(normalize(name,NFKC),'[ً-ٰٟـ]','','g'),'أإآى','اااي'),'[[:space:]]+',' ','g'))) AS key
    FROM hikmah.profiles WHERE name_key IS NULL
  ) named
) k
WHERE k.id=p.id AND k.position=1 AND k.key<>''
  AND NOT EXISTS (SELECT 1 FROM hikmah.profiles held WHERE held.name_key=k.key);

CREATE UNIQUE INDEX IF NOT EXISTS profiles_name_key ON hikmah.profiles(name_key);
