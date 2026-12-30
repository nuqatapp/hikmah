# Where Hikmah runs, and how to change or undo a release

Checked against Netlify and Supabase on 30 December 2026. Older records are in [docs/HISTORY.md](docs/HISTORY.md).

## Where things run

| Part | Where | Name |
| --- | --- | --- |
| Live site | https://hikmahgame.com | Netlify project `hikmah-wisdom-games` (`bfba38b2-602d-4890-8048-d6c6a0e4f7ea`) |
| Test copies | A link in each pull request | Netlify Deploy Previews of the same project |
| Database, login, photos | Supabase, Frankfurt | Project `vilgghdzyqdsvbaazphh` |
| Backend for the live site | Supabase Edge Function | `hikmah-api-integrity`, release `2026-12-30-short-wait`, built from commit `1497e84` |
| Backend for test copies | Supabase Edge Function | `hikmah-api-candidate`, the same release |
| Old backend | Supabase Edge Function | `hikmah-api`. **Retired** on 26 December 2026: it only answers "retired" |
| Code | https://github.com/nuqatapp/hikmah | Branch `main` is what is live |

The version of the backend that is live is always shown in `/admin` → Health. The code's own version is in `backend/version.ts`.

## Putting a change live

**The website:** merge into `main`. Netlify builds and publishes it by itself. Try the test copy first.

**The backend:** never goes live by itself. Follow [Releasing the backend](docs/OPERATIONS.md#releasing-the-backend).

**The database:** apply the new file from `supabase/migrations/` first, then the backend, then the website. In that order the live site keeps working at every step.

## Undoing a change

| What went wrong | What to do |
| --- | --- |
| The website | In Netlify, open Deploys, pick the last good one and press Publish. It takes seconds. Then undo the merge on GitHub, or the next merge brings the problem back |
| The backend | Release the previous version again: step 6 of [Releasing the backend](docs/OPERATIONS.md#releasing-the-backend) |
| The database | The migrations so far only add or widen things, so going back to the older backend is normally enough. Never delete a column in a hurry |

Known good points are saved on GitHub under Releases.

## Settings the site needs

They live in Netlify and Supabase, never in the code. `.env.example` lists them for a local copy.

| Name | Where | Secret | What it is |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Netlify | No | Address of the Supabase project |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Netlify | No | Public login key |
| `HIKMAH_BACKEND_URL` | Netlify | No | Address of the live game backend |
| `HIKMAH_BACKEND_TOKEN` | Netlify, production only | **Yes** | The key that lets the website call the backend |
| `HIKMAH_PREVIEW_BACKEND_URL` | Netlify, Deploy Previews only | No | Address of the test backend |
| `HIKMAH_PREVIEW_BACKEND_TOKEN` | Netlify, Deploy Previews only | **Yes** | The key for test copies |
| `HIKMAH_BACKEND_REGION` | Netlify, optional | No | Only to move the backend away from Frankfurt |
| `NEXT_PUBLIC_SENTRY_DSN` | Netlify | No | Where error reports go. EU addresses only |
| `SENTRY_ORG` | Netlify | No | Name of the Sentry organisation |
| `SENTRY_PROJECT` | Netlify, builds only | No | Name of the Sentry project |
| `SENTRY_AUTH_TOKEN` | Netlify, builds only | **Yes** | Optional. Makes error reports readable |
| `SENTRY_ISSUES_TOKEN` | Netlify | **Yes** | Read-only. Shows errors in the Health tab |
| `SENTRY_DSN` | Supabase function secrets | No | The same address, for the backend |

Rules for the keys:

- `HIKMAH_BACKEND_TOKEN` is marked "Contains secret values" in Netlify, for production only, with the scopes Builds, Functions and Runtime. Earlier tries with Functions alone broke the live connection.
- Never give a secret a name that starts with `NEXT_PUBLIC_`. That would send it to every browser.
- The database keeps only a scrambled copy of each backend key, in `server_credentials`. To switch a key off, set its `revoked_at`.
- After changing a setting, publish again and play one game. Netlify can say "saved" when it was not.

## Login settings in Supabase

These are set in the Supabase dashboard, not in the code.

- **Site URL** is `https://hikmahgame.com`, with `/auth/callback` allowed.
- **Email confirmation** stays on. Emails go out through Resend.
- **Password rule** must match `lib/password-rules.ts`: at least 8 characters, with letters and digits.
- **Google** returns to `https://vilgghdzyqdsvbaazphh.supabase.co/auth/v1/callback`. The site's Google button turns on by itself when Google is switched on there.
- The email texts are in `supabase/templates/`. Changing a file here does not change the email. Paste it into Supabase too.

Details and tests are in [docs/OPERATIONS.md](docs/OPERATIONS.md#auth-url-and-email-configuration).
