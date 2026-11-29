-- Arabic Missing Letters proverbs: 162 end with a full stop and 62 do not, so the blank sometimes
-- shows as "_____." and sometimes as "_____". English proverbs all end with one. Add it where missing.
-- Answers, blanks and cryptograms are unaffected (only the final character of the prompt changes).
-- Idempotent. One row already stored pre-blanked ends with "_____" and is included on purpose.
update hikmah.content
   set prompt = btrim(prompt) || '.'
 where kind = 'letters' and locale = 'ar'
   and btrim(prompt) !~ '[.!?؟…]$';
