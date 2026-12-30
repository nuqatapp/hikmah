# Hikmah | حكمة

Hikmah is a website with three word and wisdom games, in Arabic and English. Players can play alone or with friends.

**Live site:** https://hikmahgame.com

New here? Read this page first, then the floor plan in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Together they take about ten minutes.

## How it fits together

```mermaid
flowchart LR
  P[Player's phone or computer] --> W[Website<br/>Next.js on Netlify]
  P -->|sign in| A[Supabase login]
  W --> B[Game backend<br/>Supabase Edge Function]
  B --> D[(Database<br/>puzzles, games, HR)]
  B --> S[(Photo storage)]
```

1. **The website** shows the pages. It holds a private key and passes each move to the backend.
2. **The game backend** holds the rules. It deals puzzles, checks answers and pays HR points.
3. **The database** remembers everything. Only the backend can open it.

The correct answer never reaches a player's screen before the round ends.

## The games

| Game | What the player does | Seconds per round with friends | Leaderboard points |
| --- | --- | --- | --- |
| Missing Letters (`letters`) | Finds the missing word in a proverb | 90 | 15 |
| Multiple Choice (`mcq`) | Picks the right answer | 45 | 10 |
| Cryptogram (`cryptogram`) | Works out which number is which letter | 180 | 20 |

The word in brackets is the name used in the code and the database.

| Rule | Playing alone | Playing with friends |
| --- | --- | --- |
| Account needed | No. Guests can play, but nothing is saved for them | Yes |
| Players | 1 | 2 to 5 |
| Puzzles | 10, no clock | 9 rounds, the same puzzle for everyone |
| Tries | 3 in word games, 1 in Multiple Choice | The same |
| Who wins | | The first right answer wins the round. Most rounds wins the match. Equal scores are a draw |
| Going away | Come back any time. For a guest, a refresh ends the game | More than 2 minutes away and you are out |

Every game starts easy and gets harder.

**HR points** are the game's own points. They are not money. A new account gets 20. A right answer earns 3 to 7, more for a fast one, and only the first time a player solves that puzzle. Skipping a puzzle in a solo game costs 5. A guest sees their points on the screen, but only an account keeps them.

## Where things are

| Folder | What is inside |
| --- | --- |
| `app/` | The pages and web addresses. Most are a few lines that open a screen |
| `components/hikmah/` | The screens: home, play, lobby, settings, admin |
| `components/ui/` | Ready-made buttons, windows and menus from shadcn. Best left as they are |
| `lib/` | Shared code: sign-in, legal texts, languages, error reports |
| `lib/game/` | **The game rules.** `rules.ts` has the puzzles, times and points. `service.ts` has rooms, rounds and HR |
| `backend/` | The front door of the game backend |
| `db/` | How the backend talks to the database |
| `supabase/migrations/` | Every change to the real database, in order |
| `supabase/content/` | Puzzle imports |
| `supabase/templates/` | The emails players receive |
| `netlify/functions/` | The daily clean-up |
| `tests/` | Automatic checks |
| `public/` | Logo, icons and fonts |
| `docs/` | The guides |

Three things not to edit by hand:

- `supabase/functions/hikmah-api/index.js` is **built** from `backend/`, `lib/game/` and `db/`. Change those, then run `pnpm run build:backend`.
- `drizzle/` is an old database history that only the local tests use.
- `vendor/` is copied from another project.

## I want to change something

| To change | Go to |
| --- | --- |
| One puzzle, or its difficulty | `/admin` on the live site. No code needed |
| Many puzzles at once | A new file in `supabase/content/`. See its README |
| Round times | `ROUND_SECONDS` in `lib/game/rules.ts`, and the words in `how-to-play.tsx` |
| Leaderboard points | `POINTS` in `lib/game/rules.ts`, the leaderboard query in `backend/game-route.ts`, and the words in `leaderboard.tsx` |
| HR for a right answer | `reward` in `lib/game/rules.ts` |
| Welcome HR or the price of a skip | `ensureProfile` and `submit` in `lib/game/service.ts`, and the words in `home.tsx` and `lib/game/errors.ts` |
| Players per match, or minutes away | `MAX_PLAYERS` and `AWAY_MS` in `lib/game/service.ts`, and the words in `how-to-play.tsx` and `lobby.tsx` |
| The wait between rounds | `RESULT_MS` and `READY_MS` in `lib/game/service.ts`. Keep `READY_MS` at 1 second or more, so slow phones get the puzzle before it opens |
| Rounds per match | `MATCH_ROUNDS` in `lib/game/service.ts`. The database also checks this number, so add a migration first |
| Badges for match wins | `badgeName` in `components/hikmah/shared.tsx` |
| Words on a screen | The screen's file in `components/hikmah/`. Look for `t('English','Arabic')` |
| Error messages | `lib/game/errors.ts` |
| Privacy, terms and other legal pages | `lib/legal-content.ts`, and the date in `lib/site-info.ts` |
| Colours and layout | `app/playful.css`. Read [docs/BRAND.md](docs/BRAND.md) first |
| The password rule | `lib/password-rules.ts` **and** the same setting in Supabase |
| The daily clean-up | `backend/privacy-jobs.ts` |
| The database | A new file in `supabase/migrations/`. Never edit an old one |
| Add a new game | Follow the list in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#adding-a-new-game) |

File names without a folder are in `components/hikmah/`.

## Run it on a computer

You need Node.js 22.13 or newer, and pnpm.

```bash
pnpm install --frozen-lockfile
node tests/local-preview.mjs
```

This opens a private copy with pretend players and a temporary database. It prints its address and a pretend sign-in. It never touches real players.

To run the site against the test backend instead, copy `.env.example` to `.env.local`, fill in the empty values (ask the owner for the backend token) and run `pnpm dev`. Careful: the test backend uses the live database, so games and accounts made there are real.

## Before a change goes live

GitHub runs all of these for every pull request. A red cross means it must not be merged.

| Command | What it checks |
| --- | --- |
| `pnpm typecheck` and `pnpm lint` | The code is valid and tidy |
| `pnpm test:game` | All 80 starter puzzles and full games |
| `pnpm test:blank` | The missing word is hidden everywhere in a proverb |
| `node tests/privacy-lifecycle.mjs` | Accepting the terms, downloading data, deleting an account |
| `node tests/room-polling.mjs` | The play screen keeps up with a match |
| `node tests/fast-taps.mjs` | Two pretend phones play a match in a real browser: fast letters all count, and the next puzzle comes in about 3 seconds |
| `node tests/game-transport.mjs`, `node tests/backend-proxy.mjs` | The road between screen, website and backend |
| `node tests/monitoring-scrub.mjs` | Error reports carry nothing personal |
| `node tests/avatar-privacy.mjs` | Photos are stored without hidden details |
| `node tests/postgres-admin.mjs` | The built backend on a real test database |
| `pnpm build`, then `node tests/next-runtime.mjs` and `node tests/auth-runtime.mjs` | The finished website, sign-up and sign-in |

`tests/supabase-backend.py` and `tests/supabase-avatar.py` are different: they talk to the **live** backend. Do not run them without the owner's yes.

## How a change goes live

1. Make a branch and open a pull request. Netlify makes a test copy of the site and links it there.
2. The owner tries the test copy.
3. After the owner's yes, merge into `main`. **Merging publishes the website by itself** in a few minutes.
4. If `backend/`, `lib/game/` or `db/` changed, the backend is a separate step. Follow [Releasing the backend](docs/OPERATIONS.md#releasing-the-backend).

To go back, publish an earlier deploy in Netlify. See [DEPLOYMENT.md](DEPLOYMENT.md).

## Habits to keep

- **No secrets here.** This repository is public. Keys belong in Netlify and Supabase settings.
- **Both languages, always.** Every text has English and Arabic. Arabic reads right to left.
- **The backend decides.** Never trust a number, a name or an answer that comes from a browser.
- **Never show an account id** to other players.
- **Say what each part does.** Each file starts with a line on what it is for. Each main function has a line on what it does, or why.
- **Clear saves.** A commit message says what changed for the player and why, so any version can be found again.
- **Keep this page true.** When a rule changes, change it here in the same pull request.

## The guides

| Guide | Read it when |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | You want the floor plan: screens, database, connections, dependencies |
| [DEPLOYMENT.md](DEPLOYMENT.md) | You need to know where it runs, which settings it needs, or how to go back |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | You release the backend, check errors, or answer a privacy request |
| [docs/BRAND.md](docs/BRAND.md) | You touch the logo, colours or fonts |
| [docs/HISTORY.md](docs/HISTORY.md) | You wonder why something works the way it does |
| [supabase/content/README.md](supabase/content/README.md) | You add puzzles |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | You add or update a package |
