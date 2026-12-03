-- Every puzzle gets a difficulty: 1 easy, 2 medium, 3 hard. A game is dealt from easy to hard.
-- Additive: earlier backends ignore the column. Apply before deploying backend 2026-12-04-difficulty,
-- whose puzzle editor writes it.
ALTER TABLE hikmah.content ADD COLUMN IF NOT EXISTS difficulty smallint NOT NULL DEFAULT 2;
DO $$ BEGIN
  ALTER TABLE hikmah.content ADD CONSTRAINT content_difficulty CHECK (difficulty BETWEEN 1 AND 3);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- A first estimate for the puzzles that exist, matching estimateDifficulty in lib/game/rules.ts.
-- There is not enough play history to measure difficulty yet, so it goes by size: the length of the
-- missing word, or the number of letters in a cryptogram. Arabic words run shorter, so its steps are lower.
-- Multiple Choice has nothing to measure and stays medium until an administrator sets it.
UPDATE hikmah.content SET difficulty=CASE
  WHEN locale='ar' THEN CASE WHEN char_length(answer)<=3 THEN 1 WHEN char_length(answer)<=5 THEN 2 ELSE 3 END
  ELSE CASE WHEN char_length(answer)<=4 THEN 1 WHEN char_length(answer)<=6 THEN 2 ELSE 3 END END
WHERE kind='letters';
UPDATE hikmah.content SET difficulty=CASE
  WHEN locale='ar' THEN CASE WHEN char_length(regexp_replace(prompt,'[^[:alpha:]]','','g'))<=13 THEN 1 WHEN char_length(regexp_replace(prompt,'[^[:alpha:]]','','g'))<=18 THEN 2 ELSE 3 END
  ELSE CASE WHEN char_length(regexp_replace(prompt,'[^[:alpha:]]','','g'))<=20 THEN 1 WHEN char_length(regexp_replace(prompt,'[^[:alpha:]]','','g'))<=27 THEN 2 ELSE 3 END END
WHERE kind='cryptogram';
