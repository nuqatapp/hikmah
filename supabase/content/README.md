# Puzzles

The game reads its puzzles from the database table `hikmah.content`. This folder keeps the files that filled or fixed it.

**On 26 December 2026 the live game has 1,907 active puzzles:**

| | Arabic | English |
| --- | --- | --- |
| Multiple Choice (`mcq`) | 548 | 550 |
| Missing Letters (`letters`) | 251 | 422 |
| Cryptogram (`cryptogram`) | 59 | 77 |

Four more are switched off. The first 80 came from `lib/game/seed.json`, 828 came from the files below, and about 1,000 were added to the live database without a file here. The newest are 30 school questions, each in both languages.

## Add or fix puzzles

- **One puzzle:** use the Puzzle editor in `/admin`. It goes live at once.
- **Many puzzles:** write a new file here, named `YYYYMMDD_NN_what_it_does.sql`. Try it on a test database, then run it on the live one after the owner's yes. Add a row to the table below.

Rules for a good file:

1. Safe to run twice: end each insert with `on conflict (id) do nothing`.
2. Never delete a puzzle that has been played. Set `active=0` instead.
3. The missing word in Missing Letters must be one word that is in the proverb.
4. Give `difficulty` (1 easy, 2 medium, 3 hard), or leave it out for medium.

Editing a puzzle never changes a game that is being played. Each round keeps its own copy.

## The files

| File | What it does | State in production |
|---|---|---|
| `20260921_01_import_letters_cryptograms.sql` | 553 Missing Letters proverbs, 44 cryptograms | Applied 21 Sep 2026 |
| `20260921_02_import_mcq_and_held_letters.sql` | 197 general knowledge MCQ, 11 proverbs, 23 proverbs staged inactive | Applied 21 Sep 2026 |
| `20260921_04_preblank_repeated_answers.sql` | Activates 21 of the staged proverbs by storing the repeated answer already blanked | Applied 21 Sep 2026 |
| `20260921_03_activate_after_backend_deploy.sql` | Activates the last 2 staged proverbs (kingdom, تأخيرة) | Not run yet, checked 26 Dec 2026. The backend it waits for is live |
| `20261129_01_fix_mcq_wording.sql` | Rewords 4 MCQ prompts (7 × 8 is exact, longest river scoped to Africa) | Applied 29 Nov 2026 |
| `20261129_02_arabic_proverb_full_stop.sql` | Adds the missing final full stop to 62 Arabic proverbs (63 rows with one inactive) | Applied 29 Nov 2026 |

Three small fixes of 18 December 2026 are live too. Their file is still on the branch `content/fix-three-questions-2026-12-18`.

Imported ids look like `letters-<12 hex>`, `cryptogram-<12 hex>`, `mcq-<12 hex>`. The starter puzzles have short numbers, like `mcq-0`. `lib/game/seed.json` and the local tests always expect exactly 80 puzzles.

## Switch off every imported puzzle

For an emergency. Nothing is deleted. Before switching them on again, note that the four puzzles above should stay off.

```sql
update hikmah.content set active=0 where id ~ '^(letters|cryptogram|mcq)-[0-9a-f]{12}$';
```
