# Hikmah floor plan

How Hikmah is built, in pictures first. Checked against the code and the live project on 26 December 2026.

1. [The big picture](#the-big-picture)
2. [Screens](#screens)
3. [What happens when a player answers](#what-happens-when-a-player-answers)
4. [A match with friends](#a-match-with-friends)
5. [Database](#database)
6. [Connections](#connections)
7. [Who may do what](#who-may-do-what)
8. [Dependencies](#dependencies)
9. [Adding a new game](#adding-a-new-game)
10. [Clean-ups still to do](#clean-ups-still-to-do)

## The big picture

```mermaid
flowchart TB
  subgraph Browser["Player's browser"]
    UI["Screens<br/>components/hikmah"]
  end
  subgraph Netlify["Netlify: the website"]
    PAGES["Pages<br/>app/"]
    PROXY["The bridge<br/>lib/backend-proxy.ts<br/>adds the private key"]
    CRON["Daily clean-up<br/>03:00 UTC"]
  end
  subgraph Supabase["Supabase, Frankfurt"]
    AUTH["Login"]
    FN["Game backend<br/>backend/ and lib/game/"]
    DB[("Database<br/>private hikmah tables")]
    ST[("Profile photos<br/>private")]
  end
  UI --> PAGES
  UI -->|"/api/game, /api/avatar"| PROXY
  UI -->|"email and password, Google"| AUTH
  PROXY -->|"who is this?"| AUTH
  PROXY --> FN
  CRON --> FN
  FN --> DB
  FN --> ST
```

There are two programs, and they go live separately:

| Program | Code | Where it runs | How it goes live |
| --- | --- | --- | --- |
| The website | `app/`, `components/`, `lib/` | Netlify | By itself, when `main` changes |
| The game backend | `backend/`, `lib/game/`, `db/` | Supabase | By hand, see [Releasing the backend](OPERATIONS.md#releasing-the-backend) |

Why two? The backend sits next to the database, so a move with many small questions to the database stays fast. And the browser never gets a key that opens the game data.

`lib/game/rules.ts` is used by both: the backend for checking answers, the screens for names and types.

## Screens

```mermaid
flowchart LR
  HOME["Home<br/>/"] -->|play alone| PLAY["Game<br/>/play"]
  HOME -->|with friends| LOBBY["Play together<br/>/multiplayer"]
  LINK["Invite link<br/>/j/CODE"] --> LOBBY
  LOBBY --> PLAY
  PLAY -->|play again| PLAY
  HOME --> BOARD["Leaderboard<br/>/leaderboard"]
  HOME --> JOURNEY["My journey<br/>/profile"]
  JOURNEY --> SET["Settings<br/>/settings"]
  HOME --> LOGIN["Sign in, sign up<br/>/login"]
  LOGIN --> CONFIRM["Confirm email<br/>/auth/confirm"]
  CONFIRM --> RESET["New password<br/>/reset-password"]
  HOME -.administrator only.-> ADMIN["Administration<br/>/admin"]
```

| Address | Screen file in `components/hikmah/` | Needs an account |
| --- | --- | --- |
| `/` | `home.tsx` | No |
| `/play?id=...` | `play.tsx`, with `match-bar.tsx` and `player-card.tsx` in a match | Only with friends |
| `/multiplayer` and `/j/CODE` | `lobby.tsx` | Yes |
| `/leaderboard` | `leaderboard.tsx` | No |
| `/profile` | `journey.tsx` | Yes |
| `/settings` | `preferences.tsx`, `profile-form.tsx`, `avatar-cropper.tsx`, `account-security.tsx` | Only for the account parts |
| `/login`, `/reset-password` | `auth-form.tsx`, `account-consent-fields.tsx`, `signup-captcha.tsx` | |
| `/auth/confirm` | `email-confirmation.tsx` | |
| `/admin` | `admin.tsx`, `admin-health.tsx` | Administrator |
| `/privacy`, `/terms`, `/cookies`, `/contact`, `/licenses` | `legal-page.tsx`, words in `lib/legal-content.ts` | No |

The game screens share one frame, `app/hikmah.tsx`: the menu at the top, the language and theme buttons, and the links at the bottom. A page file in `app/` only tells the frame which screen to show.

`shared.tsx` holds the small pieces and data shapes that all screens use. `use-locale.ts` holds the language and theme.

## What happens when a player answers

```mermaid
sequenceDiagram
  participant S as Screen (play.tsx)
  participant W as Website (backend-proxy.ts)
  participant B as Backend (index.ts, game-route.ts)
  participant G as Rules (service.ts)
  participant D as Database
  S->>W: answer, room, round
  W->>W: from our own page? who is it?
  W->>B: the same, plus private key and player
  B->>B: is the key right? is the player allowed?
  B->>G: submit
  G->>D: read the round and its frozen puzzle
  G->>G: is it right?
  G->>D: close the round, save the answer, pay HR
  G-->>S: right or wrong, and the new state of the game
```

Three ideas make this safe:

- **All or nothing.** Each request is one database transaction (`withDatabase` in `db/raw.ts`). If something fails, nothing is saved.
- **One winner.** Two players can be right in the same instant. The command that closes a round only works while the round is open, so only the first one counts.
- **A frozen puzzle.** Each round keeps its own copy of the puzzle, the `snapshot`. Editing a puzzle in `/admin` never changes a game that is being played.

## A match with friends

```mermaid
stateDiagram-v2
  [*] --> waiting: host creates a room
  waiting --> active: host presses Start, 2 or more players
  active --> active: next round
  active --> finished: 9 rounds played, or one player left
  waiting --> abandoned: everyone left
  active --> abandoned: everyone left
  finished --> [*]: Play again opens a new room
```

There is no clock running on the server. Each player's screen asks for the room about every second (every 1.2 seconds in `play.tsx`). While an answer is showing it asks at the exact moment the next puzzle is due (`nextAsk`), so every phone has the puzzle before the round opens. When it asks, `advance` in `service.ts` looks at the time and does what is due: closes a round, opens the next one, or removes someone who is away.

| Moment | Rule |
| --- | --- |
| Start | The first round opens 3 seconds after the host presses Start |
| A round ends | At the first right answer, at the time limit, or when nobody has a try left |
| Between rounds | 3 seconds in all: 2 to see the answer, then 1 before the next puzzle opens (`RESULT_MS` and `READY_MS` in `service.ts`) |
| Host away 45 seconds | Another player becomes host |
| Player away 2 minutes | Out of the match |
| One player left | That player wins |
| Nobody there for an hour | The daily clean-up closes the match |

## Database

Everything is in a private area called `hikmah`. No browser can read it, not even with a login. Only the backend can.

```mermaid
erDiagram
  profiles ||--o{ wallet : "earns HR in"
  profiles ||--o{ members : "sits in"
  rooms ||--o{ members : "has players"
  rooms ||--|{ rounds : "has rounds"
  content ||--o{ rounds : "is dealt into"
  rounds ||--o{ attempts : "gets answers"
  content ||--o{ reports : "is reported in"
  profiles {
    text id PK
    text name "the only public name"
    uuid auth_user_id "link to the login"
    text avatar "photo file"
    int banned
  }
  content {
    text id PK
    text kind "letters, mcq, cryptogram"
    text locale "ar or en"
    text prompt
    text answer
    int difficulty "1, 2 or 3"
    int active
  }
  rooms {
    text id PK
    text code "what friends type"
    text mode "solo or multi"
    text status
    text host
  }
  rounds {
    text id PK
    text room FK
    int number
    text snapshot "the frozen puzzle"
    text winner
  }
  attempts {
    text id PK
    text round FK
    text user
    int correct
  }
  members {
    text room PK
    text user PK
    bigint last_seen
    bigint left_at
  }
  wallet {
    text id PK
    text user FK
    int amount
    text reason
  }
  reports {
    text id PK
    text content_id FK
    text message
    text status
  }
```

| Table | What it keeps |
| --- | --- |
| `profiles` | One row per account. Guests have no row |
| `content` | The puzzles. 1,907 in use on 26 December 2026: 1,098 Multiple Choice, 673 Missing Letters, 136 Cryptogram |
| `rooms` | One row per game. A solo game is a room with one player |
| `members` | Who is in which room, and when their screen last asked |
| `rounds` | The puzzles dealt to a room, and how each round ended |
| `attempts` | One answer row per player per round |
| `wallet` | One row per HR change. The balance is always the sum, never a saved number |
| `reports` | Problems players reported in a puzzle |
| `site_settings` | Small named values: the administrator, hourly limits, health counters |
| `account_consents` | Who accepted which version of the terms, and when |
| `account_erasure_jobs` | Accounts being deleted, until every part is gone |
| `storage_deletion_jobs` | Photo files still to delete |
| `server_credentials` | A scrambled copy of each private key that may call the backend |

Good to know:

- Times are milliseconds since 1970. Yes or no is 1 or 0.
- `profiles.username`, `country`, `city` and `age_group` are no longer used. The backend keeps the last three empty.
- `lib/game/seed.json` holds the first 80 puzzles. They fill an empty database and feed the tests. They are not the full list.
- The real tables come from `supabase/migrations/`. `db/schema.ts` and `drizzle/` are only for the local tests.

## Connections

| Service | What it does for Hikmah | Where in the code |
| --- | --- | --- |
| Netlify | Runs the website, makes test copies, starts the daily clean-up | `netlify.toml`, `netlify/functions/` |
| Supabase | Login, database, photos, game backend. Project in Frankfurt | `lib/supabase/`, `db/raw.ts`, `backend/` |
| Resend | Delivers the emails that Supabase login sends | Set in Supabase, not in the code. Texts in `supabase/templates/` |
| Google | Sign in with Google. The button turns on by itself when Supabase has it switched on. The player picks a nickname first, so their Google name is not shown to others unless they keep it | `app/login/page.tsx`, `app/auth/callback/`, `account-onboarding.tsx` |
| Sentry (EU) | Error reports with nothing personal in them | `lib/monitoring/`, `app/api/monitoring/` |
| GitHub | Keeps the code, runs the checks | `.github/workflows/checks.yml` |

There are no adverts, no visitor tracking and no payments. The robot check on sign-up runs on our own site.

There are two running copies of the backend with the same code: `hikmah-api-integrity` for the live site and `hikmah-api-candidate` for test copies. The first one, `hikmah-api`, is retired. Its name lives on only as the folder of the built file.

**Test copies of the website use the same login and the same database as the live site.** An account made on a test copy is a real account.

## Who may do what

| | Guest | Signed in | Administrator |
| --- | --- | --- | --- |
| Play alone | Yes | Yes | Yes |
| Play with friends, appear on the leaderboard | | Yes | Yes |
| Earn and keep HR, skip, upload a photo, report a puzzle | | Yes | Yes |
| Edit puzzles, suspend players, see health | | | Yes |

- `proxy.ts` gives each new visitor a guest id. It ends when the browser closes, so a guest keeps no games and no HR.
- `lib/site-identity.ts` decides who the player is, from the checked login. The backend trusts only this.
- A signed-in player must also have accepted the current terms (`lib/policy.ts`).
- There is one administrator, stored in `site_settings`. A new account can never become one by itself.
- Hourly limits are in `backend/request-guard.ts`: 3 sign-ups, 12 new games, 5 emails per visitor, 3 emails per address, 30 wrong room codes per player.
- Other players see a label that changes from room to room, never an account id (`publicId` in `service.ts`).

## Dependencies

What Hikmah is built on. Exact versions are in `package.json`.

| Package | What it does | If you upgrade it, test |
| --- | --- | --- |
| Next.js 16, React 19 | The website | Everything. Next.js 16 differs from older guides |
| `@supabase/supabase-js`, `@supabase/ssr` | Login | Sign up, sign in, Google, password reset |
| `postgres` | Backend to database. The version is also written in `scripts/build-backend.mjs`: keep the two the same | A full match, then the admin page |
| `altcha`, `altcha-lib` | The robot check | Sign up |
| `@sentry/nextjs` | Error reports. Each big version changes what it collects | `node tests/monitoring-scrub.mjs`, and read the settings again |
| `radix-ui`, `lucide-react`, Tailwind CSS | Windows, menus, icons, styles | How the screens look, in both languages and both themes |

`pnpm-workspace.yaml` refuses packages younger than a week and pins safe versions of a few hidden ones. That is on purpose. After changing a package, renew the licence list: see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

## Adding a new game

1. **Name it.** Add the short name to `Kind` in `lib/game/rules.ts`, with its seconds and points.
2. **Write its rules** in the same file: `snapshot` (mix it), `publicPuzzle` (hide the answer), `checkAnswer`, `solution` and `estimateDifficulty`.
3. **Open the database to it.** A new migration must add the name to the `rooms_rules` and `content_rules` checks.
4. **Let the backend accept it:** `validGame` in `service.ts`, and the `content` action and leaderboard query in `backend/game-route.ts`.
5. **Show it:** `title` and `kinds` in `shared.tsx`, a card in `home.tsx`, the board in `play.tsx`, the form in `admin.tsx`, the text in `how-to-play.tsx`.
6. **Add puzzles** in both languages, with a file in `supabase/content/`. A match needs at least 9 in each language.
7. **Test it** in `tests/game-service.mjs`, then release the backend before the website.

## Clean-ups still to do

These do not change how Hikmah works. They make the next change cheaper.

| Clean-up | Why |
| --- | --- |
| Open up the packed code in `play.tsx`, `admin.tsx`, `journey.tsx`, `leaderboard.tsx`, `lobby.tsx`, `preferences.tsx`, `app/hikmah.tsx`, `service.ts` and `game-route.ts` | Some lines hold a whole screen, up to 5,700 characters |
| Split `service.ts` into rooms, answers and players | It does three jobs |
| Let an automatic formatter keep the style | Files are written in different styles today |
| Save a private copy of all puzzles every month | About 1,000 live puzzles are only in the database, not in a file here |
| One place for the leaderboard points | The same numbers are written in two files |
| Translate the last three consent errors, and count three newer actions by name on the Health tab | They show in English only, or under "other" |
