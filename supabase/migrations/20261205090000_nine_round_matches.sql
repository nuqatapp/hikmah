-- Matches with friends become nine rounds. The room rule allowed exactly 5; it now allows 5 (rooms already
-- created) or 9. It only widens the rule and changes no rows, so the previous backend keeps working after it.
-- Apply before deploying backend 2026-12-05-play-again, which creates nine-round rooms.
ALTER TABLE hikmah.rooms DROP CONSTRAINT IF EXISTS rooms_rules;
ALTER TABLE hikmah.rooms ADD CONSTRAINT rooms_rules CHECK (kind IN ('mcq','letters','cryptogram') AND locale IN ('en','ar') AND mode IN ('solo','multi') AND status IN ('waiting','active','finished','abandoned') AND ((mode='multi' AND total IN (5,9)) OR (mode='solo' AND total BETWEEN 1 AND 10)));
