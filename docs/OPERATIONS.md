# Hikmah operations

The step-by-step guide for running Hikmah: releasing the backend, reading errors, emails, and privacy requests.
Where things run and which settings they need is in [DEPLOYMENT.md](../DEPLOYMENT.md). Older release records are in [HISTORY.md](HISTORY.md).

Operator: Areej Ali. Personal project, Jeddah, Saudi Arabia, without commercial registration. Contact: Nuqat.app@gmail.com. These facts were confirmed by the operator on 13 November 2026.

| I need to | Go to |
| --- | --- |
| Release a change to the game backend | [Releasing the backend](#releasing-the-backend) |
| Release something big, with database, backend and website together | [Coordinated release](#coordinated-release) |
| See what is failing | [Admin Health tab](#admin-health-tab) |
| Change what error reports may contain | [Error monitoring](#error-monitoring-sentry) |
| Fix or change an email or sign-in link | [Auth URL and email configuration](#auth-url-and-email-configuration) |
| Answer someone who asks about their data | [Rights requests](#rights-requests) |
| Add payments, marketing or a new outside company | [Provider, email and content evidence](#provider-email-and-content-evidence) |
| Read about the newest releases | [Newest releases](#newest-releases) |

## Coordinated release

The website is published by Netlify from `nuqatapp/hikmah`. The game backend is a separate Supabase Edge Function. Publishing the website does not update the backend.

1. **Checks.** All GitHub checks are green and the Netlify Deploy Preview works. On the preview, try both languages, both themes, a phone size, the keyboard, the legal pages, and what happens after an error.
2. **Safety.** If the release deletes or changes stored data, first confirm that a copy of the data exists and can be put back. Never merge two accounts because their names match.
3. **Database.** Apply the new migration from `supabase/migrations/`. It must be safe for the backend that is still live. New tables need row level security on, and no access for `anon` or `authenticated`.
4. **Backend.** Follow [Releasing the backend](#releasing-the-backend).
5. **Website.** Merge into `main` soon after. Guests should be able to play the whole time.
6. **Confirm.** `/admin` → Health shows no red version warning. The label `X-Hikmah-Backend-Version` on game answers matches `backend/version.ts`. Then play one full game in each language, one match with two accounts, and download and delete the data of a throwaway account. A green website release does not prove that the backend was released.
7. **Daily clean-up.** Netlify lists the scheduled function `privacy-maintenance` (03:00 UTC, 06:00 in Saudi Arabia). Look into any failed run. The next run tries the unfinished jobs again.

Test copies use their own backend, `hikmah-api-candidate`, and their own key. The settings `HIKMAH_PREVIEW_BACKEND_URL` and `HIKMAH_PREVIEW_BACKEND_TOKEN` exist only for Deploy Previews. Only the SHA-256 hash of a key is stored, in `hikmah.server_credentials`. Never change the live key to fix a test copy.

The Edge Functions have Supabase's own JWT check switched off on purpose, because the backend checks its private key itself. Keep it that way.

## Error monitoring (Sentry)

Sentry (Functional Software, Inc.) is a processor for error reports. Use an organisation created with the **European Union (EU)** data storage location, which Sentry stores at rest in Frankfurt, Germany. The location cannot be changed after the organisation is created. Some organisation metadata (account, settings, DSN keys, audit logs) is held in the United States under Sentry's documented model; error events are not.

**Coverage.** The browser and the Next.js server use `@sentry/nextjs` 11 (`instrumentation-client.ts`, `instrumentation.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `app/global-error.tsx`). The `privacy-maintenance` scheduled function and the Edge Function use the dependency-free reporter in `lib/monitoring/reporter.mjs`, which speaks Sentry's envelope protocol. Every event carries `surface` and `backend_version`, the latter taken from `X-Hikmah-Backend-Version`.

**What is sent.** Error type and message, stack trace with a few lines of this public source code around each frame, page or route address without query string, HTTP method, browser, operating system and runtime type and version (from the User-Agent, the only header kept), navigation and request breadcrumbs reduced to address, method and status, release, environment and fixed tags. Nothing else.

**What is not sent.** `@sentry/nextjs` 11 removed `sendDefaultPii` and collects every category by default. `lib/monitoring/options.ts` therefore switches every `dataCollection` category off; this is the version 11 equivalent of `sendDefaultPii: false`. Session Replay, User Feedback, tracing, logs, session counting, console capture and DOM click trails are not enabled. `lib/monitoring/scrub.mjs` then runs on every event: it removes user, cookies, headers, request bodies, query strings, local variables and extra data, and redacts emails, tokens, identifiers and query strings inside messages. Nicknames cannot be pattern matched, so every container that could hold one is removed instead. The SDK sends `infer_ip: never`.

**Location.** Sentry derives country, region and city from the sender's IP address even when *Prevent Storing of IP Addresses* is on; the 24 November preview test showed a city on a browser event. Browser reports are therefore relayed through `app/api/monitoring/route.ts` (the SDK `tunnel` option). The browser never connects to Sentry, no request header is forwarded, and Sentry sees the Netlify server's address. The browser sets its own User-Agent on the event so Sentry can still show browser, operating system and device. The Content Security Policy does not allow the Sentry host. The relay accepts only same-origin envelopes for this project's DSN that contain error events. As a second safeguard, add the Advanced Data Scrubbing rule below.

Do not add `Sentry.setUser`, free-form tags, extra data or new integrations without repeating the browser and server payload checks.

**Retention.** Sentry keeps error events for 30 days on its Developer (free) plan and 90 days on Team and Business plans. Retention is fixed when an event is ingested. The public privacy page states both figures; update it if the plan or Sentry's policy changes.

**Sentry project settings to apply once.** Security & Privacy: enable *Prevent Storing of IP Addresses* and keep *Data Scrubber* and *Use Default Scrubbers* on. Under Advanced Data Scrubbing add the rule `[Remove] [Anything] from [$user.geo.**]`, which Sentry documents as the way to remove geographic information. Leave Session Replay, tracing and uptime monitoring unused; uptime checks are stored outside the selected region. Record the data processing agreement and transfer basis with the other processor evidence.

**Configuration.** Values are listed in `.env.example`.

- `NEXT_PUBLIC_SENTRY_DSN` in Netlify, scopes Builds, Functions and Runtime. A DSN is not a secret, but it is configured in the environment only. Code accepts only `https://<key>@o<org>.ingest.de.sentry.io/<project>`; any other value disables reporting.
- `SENTRY_ORG` in Netlify, scopes Builds, Functions and Runtime.
- `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN` in Netlify, Builds scope, token marked secret. Optional: they upload source maps for readable stack traces. Without them the build skips the upload.
- `SENTRY_ISSUES_TOKEN` in Netlify, scopes Functions and Runtime, marked secret. A read-only token with `event:read` for the Health tab. It is used only by `app/api/admin/health/route.ts` against `de.sentry.io` and never reaches the browser.
- `SENTRY_DSN` as a Supabase function secret on the production game function, plus `HIKMAH_ENVIRONMENT=preview` on a candidate function if one should report separately.

Reporting stays off wherever the DSN is absent. Apply the Sentry project settings above before configuring the DSN in Production.

### Admin Health tab

`/admin` → Health is available to administrators only; the game backend performs the check. It shows the latest unresolved Sentry issues, failed game API calls and sign-in or permission errors for the last 24 hours, the last privacy-maintenance run, and the live backend release against `backend/version.ts`.

The counters are hourly rows in the private `hikmah.site_settings` table under `health:h:…`, written by the Edge Function for requests that passed the server credential check. They hold a fixed vocabulary (kind, resource, action, status, count) and no player, session or address data. Privacy maintenance deletes them after 48 hours and records its own result under `health:maintenance`. No migration is required. Wrong passwords are checked by Supabase Auth in the browser and are not counted; use the Supabase Auth logs for those.

A frontend release ahead of the backend is safe: the tab shows the version warning and a notice that health data needs the matching Edge Function.

### Releasing the backend

The built file is about 140 KB. Deploy it by reference so that no tool has to retype it:

1. Change `BACKEND_VERSION` in `backend/version.ts`. Run `pnpm run build:backend`, commit the result together with the source change and push. Note the commit hash. The checks must pass.
2. Deploy an entry file to `hikmah-api-candidate` that contains one line, `import "https://raw.githubusercontent.com/nuqatapp/hikmah/<commit>/supabase/functions/hikmah-api/index.js";`, together with the generated `deno.json`, with gateway JWT verification disabled. Supabase fetches the file once while deploying. Use the full commit hash, never a branch name, and only this repository.
3. Open the Deploy Preview and confirm that a game API answer is 200 with the expected `X-Hikmah-Backend-Version`.
4. Deploy the same two files to `hikmah-api-integrity`, the live one. Both functions should report the same bundle hash.
5. Publish the matching website, then open `/admin` → Health and confirm there is no red version warning. Complete the checks in step 6 of the coordinated release.
6. **To go back:** deploy the entry file again with the previous release's commit hash. The hash of the live release is in the table in [DEPLOYMENT.md](../DEPLOYMENT.md#where-things-run). Before a new release replaces it, note the old hash in the release notes below.

Function secrets such as `SENTRY_DSN` are set in the Supabase dashboard under Edge Functions → Secrets and apply to every function in the project. Uploading the file directly with the Supabase CLI (`supabase functions deploy <name> --project-ref vilgghdzyqdsvbaazphh --no-verify-jwt`) also works when a logged-in CLI is available.

## Auth URL and email configuration

In Supabase Authentication → URL Configuration, set Site URL to `https://hikmahgame.com`. Allow the production callback and pinned preview URLs, including callback query parameters. The pinned preview pattern is `https://deploy-preview-1--hikmah-wisdom-games.netlify.app/**`; verify a callback containing `?next=` as well as its plain path. Preserve any other verified application callbacks. Do not use an unrestricted external-domain wildcard. The app also forwards root `?code=` returns through its normal PKCE callback, with safe `next` validation.

Emails are sent through Resend (custom SMTP in Supabase). If a sign-up answers `over_email_send_rate_limit`, check the limits in Supabase and Resend; do not switch off email confirmation to get around it. Use an authenticated sender on the operator's domain, retain applicable processor/transfer evidence, and test the complete confirmation/reset return path after saving URL settings. No email password or SMTP secret belongs in chat or source code.

### Cross-browser email templates

After deploying the `/auth/confirm` landing page, install `supabase/templates/confirmation.html` as the hosted Confirm signup email and `supabase/templates/recovery.html` as Reset password. Suggested bilingual subjects: `Confirm your Hikmah email / تأكيد بريد حكمة` and `Reset your Hikmah password / تغيير كلمة مرور حكمة`. These files are not applied to the hosted project automatically by a frontend deployment.

The templates use Site URL and TokenHash. The recipient confirms the action with an explicit POST before `verifyOtp` consumes the token. No originating-browser PKCE cookie is required. A simple GET from an email scanner does not confirm or sign in; the verification route checks Origin, token format, allowed types and size, creates the session through Supabase and uses fixed local destinations. Keep link tracking disabled and test both templates after saving. Existing PKCE/OAuth callbacks remain supported for older messages. A QA email confirmed in a different browser can already be verified even if its old PKCE callback fails; check identity state before sending another email.

## Native email confirmation form policy

The confirmation landing page uses `strict-origin` referrer metadata: only the site origin can be sent, never the token-bearing path/query. Do not replace this with `no-referrer` on the native POST landing page: browsers can then send `Origin: null`, which the verification route correctly rejects. The verification response still uses `no-referrer`. Preserve rejection of foreign, opaque and missing origins; verify a real browser button submission as well as the HTTP/runtime tests when changing this flow.

## Rights requests

Check the support inbox regularly. Record receipt date, request type, due date, identity-verification method, outcome, necessary retention exception and completion date in a restricted register. Do not copy passwords, identity documents or unnecessary account data into tickets.

Normally respond within 30 days under the Saudi PDPL implementing rules. Explain any legally available extension and any lawful retention exception. Verify a requester through the authenticated account or a proportionate alternative; verify a guardian's authority where needed. An email-verification plus attestation record alone does not establish legal guardianship in every case.

Account settings provide readable export and full erasure. Erasure first removes game data and identifiers in a transaction, then deletes private avatars and the Auth account. A failed provider cleanup stays pending for retry. Completed jobs retain a minimal status record for 30 days. Do not recreate erased data from backups. If a backup is restored for disaster recovery, reapply recorded erasures before allowing normal access.

## All-ages play

Guest play remains available to all ages. Accounts require a person with legal capacity or a legal guardian managing the account with their own verified email. Do not collect an exact birthday or identity document by default. A child's nickname, public results and optional photo can still be personal data. Use proportionate guardian verification and avoid identifying children in profile content. Review this process against Saudi requirements before describing it as legally verified.

## Provider, email and content evidence

Maintain a processor/transfer assessment covering Supabase (Frankfurt), Netlify (including U.S. infrastructure), Sentry error monitoring (event storage in Frankfurt, Germany; a U.S. company with organisation metadata in the United States; 30 or 90 day error retention by plan), Gmail support and enabled OAuth providers. Record contractual safeguards, applicable transfer mechanism, subprocessors, security measures, retention and the actual necessity of each data flow. Public disclosure alone does not satisfy transfer requirements.

Verify SMTP delivery, confirmation/reset templates, sender identity, session revocation and configured log/backup retention in the provider dashboards. Current application code sends no marketing campaigns. If marketing is added, obtain the applicable separate consent and implement a free working unsubscribe/suppression process before sending it.

The game currently has no monetary checkout, subscription or paid HR. The separate fees and refunds page was removed on 26 December 2026 because Hikmah takes no money; `/refunds` now redirects to `/terms`, whose "Free play and HR" section says play is free and HR points are not money. Bring back a fees page only if payments are added. Re-review total prices, invoices, cancellation/refund rights and renewals before adding payments. Do not add unsupported outcome claims or fabricated reviews.

Keep evidence of logo/content ownership and permission for imported wording or images. Software notices are served at `/third-party-notices.txt`; regenerate them after dependency changes. The selected design self-hosts unmodified Lalezar and Readex Pro WOFF2 files. Their SIL OFL licences and Fontsource source/version credits are served under `/assets/fonts/`; preserve these notices when changing typography.

## Newest releases

The newest release notes go here, at the end. When a newer one arrives, older ones move to [HISTORY.md](HISTORY.md).

### Nine-round matches and Play again (`2026-12-05-play-again`)

Matches with friends are nine rounds instead of five. When a match ends, Play again opens one waiting room with a new code for the whole table: every player whose results screen checked in during the last 30 seconds is seated, the host stays host if still there, and scores start from zero because the rounds are new. The new room's id is derived from the finished room's id, so simultaneous presses all reach the same room. A player who was away presses Play again (shown as Join your friends) to take a seat while the room is still waiting. In any waiting room the host can change the game and the puzzle language; the puzzles are dealt again. Starting still locks the room.

Order matters:

1. Apply migration `20261205090000_nine_round_matches`. It widens the `rooms_rules` check from `total=5` to `total IN (5,9)` for matches and changes no rows, so the live backend keeps working after it. Without it the new backend cannot create a match (check constraint `rooms_rules`).
2. Deploy the Edge Function from the release commit (candidate, then `hikmah-api-integrity`) and confirm `X-Hikmah-Backend-Version` reads `2026-12-05-play-again`.
3. Publish the frontend. Ahead of the backend it would show nine rounds in the rules text while rooms still have five, and Play again and the host's game picker would answer `Unknown action.`

Rollback: redeploy the previous entry file (`2026-12-05-code-limit`) and republish the previous frontend. The widened check can stay; nine-round rooms created meanwhile play out normally on the older backend, which reads the round count from each room.


### Fast letters and a 3 second wait (`2026-12-30-short-wait`)

Areej played with friends on 30 December 2026 and found two problems. The wait between rounds was 8 to 9.7 seconds (6 seconds of answer, 2 of countdown, and up to one more until a phone asked). And when two thumbs tapped the letters fast, letters got lost, because a phone's normal click belongs to one finger at a time. She chose both changes.

- **Backend:** `RESULT_MS` (2 seconds) and `READY_MS` (1 second) in `lib/game/service.ts`. The room now tells the screens `resultMs`. No database change.
- **Website:** `touch-button.tsx` counts a letter when the finger touches, and takes it back when the touch becomes a scroll. `nextAsk` in `play.tsx` makes every phone ask at the moment the next puzzle is due.

Order: the website first, then the backend. The new website with the old backend waits as before. An old page left open with the new backend still works, but can get a puzzle up to about a second late until it is refreshed.

Rollback: redeploy the backend entry file with commit `03da26bbb11e61affd4a24449f625d0c79a0e345` (`2026-12-05-play-again`), and publish the previous website. Either one can go back alone.

### Google sign-in and nicknames (26 December 2026)

A player who joins through Google (or any provider other than Hikmah's own email sign-up) starts with a neutral name such as "Player 2". Their Google name is never written as their public nickname. On their first visit the guardian and consent step also asks for a nickname, with the Google name offered in the box and a note that other players will see it; they keep it or change it. The suggestion comes from `/api/account/suggested-name`, returned only to that signed-in player. `lib/auth.ts` decides this from `app_metadata.provider`. The Google name itself stays only in Supabase Auth's private user record. Keep Google sign-in off in Supabase until this release is live.

### Sign up with an email that already has an account (26 December 2026)

Areej asked that a player who signs up with an email that already has an account is told so, with a Sign in button right in the message, and that a failed sign-in offers Create account and Forgot password buttons in the message. `/auth/signup` now answers 409 `account_exists` when Supabase returns a user with no identities (a confirmed account, email or Google). That answer comes only after the robot check and the signup guard's limits. An account that exists but was never confirmed still gets the normal "Check your email" answer, because Supabase sends it a new confirmation email. Sign-in does not look up emails: Supabase gives the same error for a wrong password and an unknown email, so the message stays "We couldn't sign you in... New here? Create an account." The typed email is carried to the other form.

### Guests keep nothing (26 December 2026)

Areej asked that guests can play and win but keep nothing, so that keeping games and HR is the reason to sign up. Site-only changes: the `hikmah_guest` cookie is now a browser-session cookie (no `maxAge`), the "Pick up where you left off" box shows only to signed-in players, and a guest who refreshes the page of a running game gets a clean "Your guest game has ended" screen (the old game is closed with `leave`). Moving between pages inside the site is not a refresh. During play a guest sees their HR counted on screen only, with the same amounts an account earns (`reward` in `lib/game/rules.ts`), and a line that it is lost on refresh. The backend still stores no wallet rows for guests. Not built, because it needs a backend change: moving a finished guest result into a new account. Until that exists, the end screen does not promise to save the result.

## Google sign-in: two fixes (26 Dec 2026)

**Redirect loop.** The live host copies the old query string onto a redirect whose address has none (for example `/login?foo=1` answered with "go to /" lands on `/?foo=1`). After a Google sign-in this carried the used sign-in code back to the home page, which sent it to the callback again, which failed, and so on (ERR_TOO_MANY_REDIRECTS). Now:
- The home page sends a code or an error on only for a visitor who is **not** signed in. A signed-in visitor just sees the home page, and the page removes the leftover code or error from the address bar (`lib/auth-leftovers.ts`).
- The callback (`app/auth/callback/route.ts`): if a code fails while the visitor is already signed in, it goes on to the page instead of showing a sign-in error.
- Older email links that return to "/" with a code still work for a signed-out visitor.
- Test: `tests/auth-runtime.mjs` follows redirects the way such a host does and fails on any loop.

**Google first visit.** The game server refuses a nickname change until the account terms are accepted, but the first-visit step saved the nickname first, so every Google sign-up stopped on "Review the account terms and guardian choices before playing with an account." Now the step saves the terms first, then the nickname (`lib/account-first-visit.ts`). If the nickname is refused, the player stays on the step with the message and can try again, and their public name stays the neutral "Player N". If they reload at that point, they are asked only for the nickname. Hikmah's own email accounts are never asked again. Test: `tests/account-first-visit.mjs`.
