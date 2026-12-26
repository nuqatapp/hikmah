# Hikmah privacy and release operations

Operator: Areej Ali. Personal project, Jeddah, Saudi Arabia, without commercial registration. Contact: Nuqat.app@gmail.com. These facts were confirmed by the operator on 13 November 2026.

## Coordinated release

The frontend is deployed by Netlify from `nuqatapp/hikmah`. The game backend is a separate Supabase Edge Function. A frontend deploy does not update that function.

1. Require the game/privacy CI checks and a successful Netlify Deploy Preview. Verify legal pages, both languages/themes, mobile layouts, keyboard controls and error recovery there.
2. Before enabling destructive maintenance, confirm the provider's backup retention and recovery process. Preserve the 13 unlinked legacy game profiles until ownership is established; never merge by nickname.
3. Migration `20261113084133_privacy_account_lifecycle` was applied to the confirmed project `vilgghdzyqdsvbaazphh` on 13 November 2026. It is additive. RLS is enabled on all three new private tables; verified `anon`/`authenticated` access is denied. Existing records were preserved.
   The same backend is deployed separately as `hikmah-api-candidate` for preview validation. Configure `HIKMAH_PREVIEW_BACKEND_URL` and the secret `HIKMAH_PREVIEW_BACKEND_TOKEN` in the Netlify Deploy Previews context only, with Functions scope. Provision only its SHA-256 hash in the private `hikmah.server_credentials` table. Production continues using `HIKMAH_BACKEND_URL` and `HIKMAH_BACKEND_TOKEN`; never overwrite the Production secret to fix a preview. The preview credential can be revoked independently when no longer needed.
4. Run `pnpm run build:backend`. Deploy the generated `supabase/functions/hikmah-api/index.js` and `deno.json` to the production function. Since 22 November 2026 that is `hikmah-api-integrity`; the directory name is only the build output path. Confirm the function behind the production `HIKMAH_BACKEND_URL` before deploying. Preserve its existing private server-token gate. Its gateway JWT setting is deliberately disabled because the function implements its own credential verification.
5. Publish the matching frontend promptly. Signed-in game actions require current account authorisation; an older frontend cannot complete that onboarding. Use a coordinated release window. Keep guest play available.
6. Verify that `X-Hikmah-Backend-Version` matches `BACKEND_VERSION` in the release's `backend/version.ts`, re-exported by `backend/index.ts` (the integrity release uses `2026-11-22-integrity`, the monitoring release `2026-11-24-monitoring`). The header is sent on every backend response, including errors. The admin Health tab shows both values and a red warning when they differ. Check it on game API responses, a complete session in each mode/language, two-account multiplayer, export and erasure with disposable accounts, and measured request latency. Do not infer a successful backend release from the Netlify commit alone.
7. Confirm Netlify registered the daily `privacy-maintenance` scheduled function (03:00 UTC / 06:00 Saudi time) and its production runtime has `HIKMAH_BACKEND_URL` and `HIKMAH_BACKEND_TOKEN`. A failed run must be investigated; the next daily run retries durable pending jobs.

No secret belongs in a browser bundle or this document. Supabase needs its existing server-side DB URL and service-role key. Netlify needs its existing private proxy token. `HIKMAH_BACKEND_REGION` optionally overrides the default Frankfurt function routing.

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

The built bundle is about 117 KB. Deploy it by reference so that no tool has to retype it:

1. Run `pnpm run build:backend`, commit the result with the source change and push. Note the commit hash. CI must pass.
2. Deploy an entry file to `hikmah-api-candidate` that contains one line, `import "https://raw.githubusercontent.com/nuqatapp/hikmah/<commit>/supabase/functions/hikmah-api/index.js";`, together with the generated `deno.json`, with gateway JWT verification disabled. Supabase fetches the bundle once while deploying. Use the full commit hash, never a branch name, and only this repository.
3. Open the Deploy Preview and confirm a game API response is 200 with the expected `X-Hikmah-Backend-Version`.
4. Deploy the same two files to `hikmah-api-integrity`. The two functions should report the same bundle hash.
5. Publish the matching frontend, then open `/admin` → Health and confirm there is no red version warning. Complete the checks in step 6 of the coordinated release.
6. Rollback: deploy the entry file again with the previous release's commit hash (f067045 for `2026-11-22-integrity`). The site keeps working against the older backend; only the Health data is unavailable.

Function secrets such as `SENTRY_DSN` are set in the Supabase dashboard under Edge Functions → Secrets and apply to every function in the project. Uploading the bundle directly with the Supabase CLI (`supabase functions deploy <name> --project-ref vilgghdzyqdsvbaazphh --no-verify-jwt`) remains valid when a logged-in CLI is available.

The 27 November 2026 release followed these steps: candidate version 7 and production version 3 from commit 14df003.

Release `2026-11-29-leaderboard-2` adds two things that only take effect once the Edge Function is deployed: the leaderboard lists verified, unsuspended accounts only (the 12 leftover `multiplayer-test-20260919-*` fixture profiles and any other unlinked profile no longer rank; nothing is deleted), and the `email-guard` resource that caps confirmation and password-reset emails at 5 an hour per visitor and 3 an hour per address. The matching frontend is safe ahead of the backend: the board is simply unfiltered and email requests are sent without the cap until the function is live.

Release `2026-11-29-names` makes display names unique. Order matters: apply migration `20261129200000_unique_display_names` first (additive; the previous backend ignores the new `name_key` column), then deploy the Edge Function. The backend writes `name_key` on every profile insert and update, so deploying it before the migration breaks account creation. The migration renames nobody: for each existing name one profile keeps the claim (verified accounts first, then the oldest) and any other profile with that name must choose a different one the next time it saves its profile. A new account whose name is held gets the next free numbered variant, for example `Aroja 2`, and the sign-up form reports a taken nickname before the email is sent. Never merge accounts by nickname.

Released 29 November 2026: migration `unique_display_names` applied, then candidate version 10 and production `hikmah-api-integrity` version 5 from commit 759dea2 (same bundle hash), verified on Deploy Preview 24 and on the production domain. Rollback: redeploy the entry file with commit d5e3b07 (`2026-11-29-multigame`); the `name_key` column can stay.

### Account, profile and invites (30 November 2026)

Three phases, none with a database change. Phase 1 (Settings hub, change password and email, header account menu) is frontend only. Phase 2 (`2026-11-29-player-card`, production version 6 from commit 9f0d8b1) adds the `room-player` action, which answers only for members of the same room. Phase 3 (`2026-11-30-invites`) makes rooms invite only: the `lobby` action serves no rooms, new codes are six characters from `ACDEFGHJKLMNPQRTUVWXY34679`, older eight-character codes still join, and `/j/CODE` opens a join card for signed-in friends. Deploy the backend before the frontend for phases 2 and 3; a frontend ahead of it only shows an error on the card. Rollback for any phase is a Netlify republish plus redeploying the previous entry file.

In Supabase Authentication, turn on the setting that requires the current password when updating it: the Settings form already sends it, and without the setting the check is enforced only in the browser. Install `supabase/templates/email-change.html` as the hosted Change email address template (suggested subject: `Confirm your Hikmah email change / تأكيد تغيير بريد حكمة`); a frontend deployment does not apply it. Its link opens `/auth/confirm` with `type=email_change`, so the change can be confirmed in any browser and the confirming browser is never signed in. Until it is installed, the default hosted link keeps working: it returns through `/auth/callback?next=/settings?email=check`, and a return without a usable code (another browser, the first of two confirmations, an expired link) shows an explanation in Settings or on the sign-in page instead of a sign-in error. Test both addresses with a real inbox after any template change.

## Avatar privacy (`2026-12-01-avatar-privacy`)

No database change. Photos are cropped in the browser to a 512x512 WebP (JPEG where the browser cannot write WebP), so the original file never leaves the device. The backend then rebuilds every upload from its picture data alone (`lib/game/avatar-image.ts`): EXIF including GPS, XMP, ICC profiles, comments and trailing bytes are dropped, anything larger than 512x512 is refused, and the rebuilt file is checked again before it is stored. `node tests/avatar-privacy.mjs` covers this.

Release order: deploy the backend first, then the frontend. An older frontend against the new backend can only upload photos that are already 512x512 or smaller; larger ones get a clear bilingual message until the page is reloaded.

Avatars stored before this release were saved byte for byte. After the backend is live, clean them once from a trusted machine:

1. `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/reprocess-avatars.mjs` reports how many files need cleaning and changes nothing.
2. Add `--apply` to rewrite them. Each file keeps its path and format, is turned upright, scaled to fit 512x512 and read back to confirm it is clean. Clean files are skipped, so it is safe to run again.
3. Run step 1 once more and confirm `pending` and `failed` are both 0. Browsers may show a cached copy for up to a day.

The service-role key is used only in that shell. Do not add it to Netlify or commit it.

## One public name (`2026-12-02-one-name`)

No database change. The display name is the only public name. `profiles.username` stays in the database with its stored values, and the backend no longer reads or writes it: it is gone from the profile form, the player card, the room-player response and the admin player list. A player's own data export still includes the stored value.

The backend release went live on 3 December 2026, so the profile form no longer sends a username at all.

## Repeat guess (`2026-12-03-repeat-guess`)

No database change. In Missing Letters and Cryptogram a wrong guess is stored in `attempts.answer` as `<count>:<what was guessed>`, so the identical answer sent again costs nothing. Older rows hold the count alone and read the same way. After a rollback to an earlier backend, a round in progress with a new-style row would read as zero guesses used; finished rounds are unaffected.

## No account ids to other players (`2026-12-03-public-ids`)

No database change. An account id contains the Supabase login id, so it is no longer sent to anyone but its owner and administrators. The leaderboard, which guests can read, returns a `rank` and no id. Inside a room, players, host and round winners are named by a label derived from the room and the account (`publicId` in `lib/game/service.ts`): stable for that table, different at every other table, and not reversible. The player card is requested by that label. A player's own profile and the admin screens still carry real ids, because banning and support need them.

Open tabs keep working through the release: the play screen treats ids as opaque and picks up the labels on its next poll.

## Leaving a match forfeits it (`2026-12-03-leaver-forfeit`)

No database change. A player who leaves a multiplayer match before it finishes keeps the rounds already won on the scoreboard but cannot take the match: the room state marks them `forfeited` and lists them after the players who stayed, and the match-win count on profiles and player cards ignores them. Leaving the results screen after the match has finished is not a forfeit. The result heading is personal: "You win!" for the winner, "<name> wins." for everyone else.

Match wins are counted when read, so matches already played are re-counted under this rule as soon as the backend is live. A past match won by someone who left early no longer counts for them.

## Remove photo (`2026-12-03-remove-photo`)

No database change. Settings has a Remove photo button: the avatar upload endpoint accepts `remove=1`, clears `profiles.avatar` and deletes the stored file once the change commits. Against an older backend the button answers with the "Choose an image" message and changes nothing, so deploy the backend before or with the frontend.

## Match rules (`2026-12-04-match-rules`)

No database change. These came from a two-player session on 3 December 2026 in which a hard word left both players waiting out the clock, and a match carried on after one player had gone.

- **A round ends as soon as nobody can answer.** In every game, when each player still at the table has answered the quiz, used three guesses or skipped, the round closes with no winner and shows the answer. Before, only Multiple Choice did this.
- **Skip round.** In a match a player can give up the round (`pass`). It is final for that round and scores nothing. The puzzle does not come back.
- **Deadlines are exact.** A timed-out round is stamped at its deadline, not at whenever a screen next polled, so a late poll no longer stretches the round.
- **A match needs two players.** When a player leaves a running match and one remains, the match finishes and the remaining player takes it whatever the score. With two or more remaining it carries on.
- **30 seconds away is a departure.** A player whose screen has not polled for 30 seconds of play is removed, noticed by whoever is still polling. A phone that locks or switches app for that long drops its player; they are told why when they return and cannot rejoin a started match.
- **Tables seat five**, down from eight.
- The daily maintenance run marks as abandoned any match that nobody has polled for an hour, so it stops being offered as a game to resume.

Rollback: redeploy the previous backend commit. Matches in progress during a rollback keep whatever state they reached.

## Difficulty (`2026-12-04-difficulty`, migration `20261204090000_content_difficulty`)

Every puzzle has a difficulty: 1 easy, 2 medium, 3 hard. A game is dealt from easy to hard (5 rounds: 1 1 2 2 3; 10 rounds: 1 1 1 1 2 2 2 3 3 3), still preferring puzzles the player has not met. Each puzzle shows its level.

The migration is additive: it adds `content.difficulty` with default 2 and a range check, then sets a first estimate by size, because there is not enough play history to measure. Missing Letters goes by the length of the missing word, Cryptogram by its number of letters, with lower steps for Arabic. Multiple Choice has nothing to measure and stays medium. The puzzle editor in `/admin` has a Difficulty field; "Automatic" re-estimates by size.

Order: apply the migration first, then deploy the backend. The earlier backend ignores the column, and this backend's puzzle editor needs it. Rollback: redeploy the previous backend; the column can stay.

The estimate is rough. A short rare word reads as easy and a long common one as hard. Correct levels in `/admin` as you notice them; once puzzles have enough attempts the level can be measured from how often they are solved.

## Two minutes to reconnect (`2026-12-04-away-two-minutes`)

No database change. The 30 second rule from `2026-12-04-match-rules` was too tight for phones, which stop polling when the screen locks or another app is opened. A player whose screen has been silent is now removed after **2 minutes** of play. Once a player has been silent for 10 seconds, everyone at the table sees who it is and a countdown to their removal. Nobody, host included, can put another player out: removal is automatic only.

## Room code guessing (`2026-12-05-code-limit`)

No database change. Joining by code and previewing an invitation count each wrong code per player, 30 an hour, then answer 429 with `Retry-After` until the hour turns. Only misses count, so joining real rooms is never limited. The counter lives in `site_settings` under `guard:<date>:code-miss:<hour>:<digest>`; the digest is of the account, never the id itself, and the daily maintenance run prunes the keys with the other guards.

## Signup protection rollout

The production release includes migration `20261122181220_require_verified_email_signup`. Apply it before enabling the Supabase **Before User Created** hook. The migration installs the function and its grants. Enabling the hook is a separate Auth dashboard action.

The signup route needs the matching backend's `signup-guard` resource. The older frontend also omits the client identifier required by the new game-creation limiter. Stage the matching backend alongside the current endpoint and switch the production frontend and its backend URL together, or use a coordinated maintenance window. Verify a fresh guest game and a disposable email signup on the production domain before enabling the hook. Then check email delivery, confirmation, return to the original invite, and a two-account match on the published site. Keep the older endpoint available until those checks are complete.

## Auth URL and email configuration

The live QA on 14 November 2026 found a confirmation link returning to `localhost:3000`. In Supabase Authentication → URL Configuration, set Site URL to `https://hikmahgame.com`. Allow the production callback and pinned preview URLs, including callback query parameters. The pinned preview pattern is `https://deploy-preview-1--hikmah-wisdom-games.netlify.app/**`; verify a callback containing `?next=` as well as its plain path. Preserve any other verified application callbacks. Do not use an unrestricted external-domain wildcard. The app also forwards root `?code=` returns through its normal PKCE callback, with safe `next` validation.

The operator confirmed receipt of both QA confirmation and password-reset emails. A further signup returned `over_email_send_rate_limit`. Verify custom SMTP configuration and the project's configured limits before public launch; do not disable email confirmation to work around the limit. Use an authenticated sender on the operator's domain, retain applicable processor/transfer evidence, and test the complete confirmation/reset return path after saving URL settings. No email password or SMTP secret belongs in chat or source code.

### Cross-browser email templates

After deploying the `/auth/confirm` landing page, install `supabase/templates/confirmation.html` as the hosted Confirm signup email and `supabase/templates/recovery.html` as Reset password. Suggested bilingual subjects: `Confirm your Hikmah email / تأكيد بريد حكمة` and `Reset your Hikmah password / تغيير كلمة مرور حكمة`. These files are not applied to the hosted project automatically by a frontend deployment.

The templates use Site URL and TokenHash. The recipient confirms the action with an explicit POST before `verifyOtp` consumes the token. No originating-browser PKCE cookie is required. A simple GET from an email scanner does not confirm or sign in; the verification route checks Origin, token format, allowed types and size, creates the session through Supabase and uses fixed local destinations. Keep link tracking disabled and test both templates after saving. Existing PKCE/OAuth callbacks remain supported for older messages. A QA email confirmed in a different browser can already be verified even if its old PKCE callback fails; check identity state before sending another email.

### Verified production release, 14 November 2026

PR 1 was merged as `100075aa04977acbd4bd964eecfa7d1e25822118`. Production Netlify deploy `6af838813e093aa947978cae` published at 13:32 Saudi time; the matching production `hikmah-api` became version 4 with the same compiled candidate digest and response version `2026-11-14-privacy-2`. Sixty production solo rounds passed across all three games and both languages. The live security suite and signed-in account consent/reward/export/avatar checks passed. The owner confirmed the newest QA email; password sign-in verified the account after its cross-browser PKCE callback failed. Real two-account multiplayer remains pending email capacity.

Netlify registered `privacy-maintenance` for `0 3 * * *` (06:00 Saudi time); this proves registration, not a completed scheduled run. Production proxy and scheduled function both have the existing Functions-scoped backend URL/token. Deployment metadata reports Netlify functions in `us-east-2`; Supabase is Frankfurt. The Supabase organization is currently Free, and the owner reports no outside backups/exports. Current plan documentation provides no automatic daily backups for Free and lists one-day API/database log retention; confirm actual dashboard changes before relying on these defaults. Do not describe backups as guaranteed. Preserve all 13 unlinked legacy profiles.

The latest Supabase security advisor reports leaked-password protection disabled. This optional provider feature requires Pro or above; do not incur an upgrade without the owner's decision. The owner chose not to upgrade (15 December 2026). Instead the password rule is stricter on the Free plan: at least 8 characters with at least one English letter (A to Z) and one number (0 to 9). The rule lives in one file, `lib/password-rules.ts`, which the sign-up route, the sign-up and reset form and the account password change all use. The matching Supabase setting is Authentication > Sign In / Providers > Email: Minimum password length 8, Password requirements "Letters and digits". If either side changes, change the other in the same release, and ship the app text before tightening Supabase so players never see an old message. This still does not replace provider-enforced compromised-password checks. Custom SMTP remains necessary; a retry again hit the sending limit.

### Final multiplayer and erasure verification

Both approved QA emails were confirmed. Six real production multiplayer matches completed 30 rounds across every game/language combination. Identical puzzle, host/start, concurrent-answer, duplicate-submit, final-score and saved-balance checks passed. PostgreSQL verification found one correct attempt and one winner award for each of the 30 rounds. A QA assertion initially expected internal wallet IDs in the readable export; that assertion was corrected to the actual minimal export fields and independently checked against the database.

Both disposable accounts were then erased through the live API. Auth/provider cleanup completed, old sessions became guests and the uploaded avatar returned 404. SQL found no remaining QA Auth/profile/consent/attempt/wallet/membership/host/winner identifiers; all 13 unlinked legacy profiles remained. The disclosed minimal completed-erasure status records remain for 30 days. Local QA passwords and cookies were cleared.

The owner created a Resend account and opened the pending `auth.hikmahgame.com` domain. The displayed sending region is Tokyo. Its actual required DNS records are one DKIM TXT and two CNAMEs; use the current dashboard values, not a generic older SPF/MX example. DNS and SMTP/template activation remain pending. Do not overwrite root website or mail-forwarding records. The essential-storage notice now occupies normal page flow so it cannot cover sign-in errors, buttons or keyboard focus.

### SMTP activation and real-token format fix

The three required DNS records were saved in Namecheap. Public DNS matches every provider value; the website addresses, www CNAME and root mail forwarding match the before-change snapshot. Resend now reports the domain Verified and Forge Ready. Open/click tracking is not configured. The default opportunistic recipient TLS policy remains; an encrypted-only policy was not enabled because the owner did not choose that availability tradeoff.

Supabase custom SMTP is enabled with `smtp.resend.com:465`, username `resend`, sender `noreply@auth.hikmahgame.com` and name `Hikmah / حكمة`. Its key is sending-only and restricted to this domain. No key is in source, reports or local files; the temporary clipboard and runtime variable were cleared. Supabase raised the email limit to 30/hour; the provider's own quota still applies. Both hosted email templates were replaced and their complete saved source was compared with the prepared HTML after reloading the editor. The first new signup request was accepted and the owner received the new-format link.

That real link exposed a validator error: Supabase hashes can carry a `pkce_` prefix, which the hex-only landing/POST validators rejected. The shared bounded URL-safe validator now keeps the opaque hash unchanged and delegates authenticity/expiry to Supabase. Runtime checks cover prefixed signup/recovery tokens without an originating-browser cookie, malformed hashes, upstream rejection, scanner GETs, replay and redirect isolation. Finish real confirmation/reset verification before declaring the email work complete. Public privacy wording now names Resend and its actual sending/storage locations, with its own updated date. The removed registration-status disclaimer must not be reinstated or replaced with an invented registration number.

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

## Nine-round matches and Play again (`2026-12-05-play-again`)

Matches with friends are nine rounds instead of five. When a match ends, Play again opens one waiting room with a new code for the whole table: every player whose results screen checked in during the last 30 seconds is seated, the host stays host if still there, and scores start from zero because the rounds are new. The new room's id is derived from the finished room's id, so simultaneous presses all reach the same room. A player who was away presses Play again (shown as Join your friends) to take a seat while the room is still waiting. In any waiting room the host can change the game and the puzzle language; the puzzles are dealt again. Starting still locks the room.

Order matters:

1. Apply migration `20261205090000_nine_round_matches`. It widens the `rooms_rules` check from `total=5` to `total IN (5,9)` for matches and changes no rows, so the live backend keeps working after it. Without it the new backend cannot create a match (check constraint `rooms_rules`).
2. Deploy the Edge Function from the release commit (candidate, then `hikmah-api-integrity`) and confirm `X-Hikmah-Backend-Version` reads `2026-12-05-play-again`.
3. Publish the frontend. Ahead of the backend it would show nine rounds in the rules text while rooms still have five, and Play again and the host's game picker would answer `Unknown action.`

Rollback: redeploy the previous entry file (`2026-12-05-code-limit`) and republish the previous frontend. The widened check can stay; nine-round rooms created meanwhile play out normally on the older backend, which reads the round count from each room.


### Google sign-in and nicknames (26 December 2026)

A player who joins through Google (or any provider other than Hikmah's own email sign-up) starts with a neutral name such as "Player 2". Their Google name is never written as their public nickname. On their first visit the guardian and consent step also asks for a nickname, with the Google name offered in the box and a note that other players will see it; they keep it or change it. The suggestion comes from `/api/account/suggested-name`, returned only to that signed-in player. `lib/auth.ts` decides this from `app_metadata.provider`. The Google name itself stays only in Supabase Auth's private user record. Keep Google sign-in off in Supabase until this release is live.

### Sign up with an email that already has an account (26 December 2026)

Areej asked that a player who signs up with an email that already has an account is told so, with a Sign in button right in the message, and that a failed sign-in offers Create account and Forgot password buttons in the message. `/auth/signup` now answers 409 `account_exists` when Supabase returns a user with no identities (a confirmed account, email or Google). That answer comes only after the robot check and the signup guard's limits, so it cannot be used for fast bulk lookups, but anyone who passes them can learn that an email has an account; that is the accepted trade-off. An account that exists but was never confirmed still gets the normal "Check your email" answer, because Supabase sends it a new confirmation email. Sign-in does not look up emails: Supabase gives the same error for a wrong password and an unknown email, so the message stays "We couldn't sign you in... New here? Create an account." The typed email is carried to the other form.

### Guests keep nothing (26 December 2026)

Areej asked that guests can play and win but keep nothing, so that keeping games and HR is the reason to sign up. Site-only changes: the `hikmah_guest` cookie is now a browser-session cookie (no `maxAge`), the "Pick up where you left off" box shows only to signed-in players, and a guest who refreshes the page of a running game gets a clean "Your guest game has ended" screen (the old game is closed with `leave`). Moving between pages inside the site is not a refresh. During play a guest sees their HR counted on screen only, with the same amounts an account earns (`reward` in `lib/game/rules.ts`), and a line that it is lost on refresh. The backend still stores no wallet rows for guests. Not built, because it needs a backend change: moving a finished guest result into a new account. Until that exists, the end screen does not promise to save the result.

## Google sign-in: two fixes (26 Dec 2026)

**Redirect loop.** The live host copies the old query string onto a redirect whose address has none (for example `/login?foo=1` answered with "go to /" lands on `/?foo=1`). After a Google sign-in this carried the used sign-in code back to the home page, which sent it to the callback again, which failed, and so on (ERR_TOO_MANY_REDIRECTS). Now:
- The home page sends a code or an error on only for a visitor who is **not** signed in. A signed-in visitor just sees the home page, and the page removes the leftover code or error from the address bar (`lib/auth-leftovers.ts`).
- The callback (`app/auth/callback/route.ts`): if a code fails while the visitor is already signed in, it goes on to the page instead of showing a sign-in error.
- Older email links that return to "/" with a code still work for a signed-out visitor.
- Test: `tests/auth-runtime.mjs` follows redirects the way such a host does and fails on any loop.

**Google first visit.** The game server refuses a nickname change until the account terms are accepted, but the first-visit step saved the nickname first, so every Google sign-up stopped on "Review the account terms and guardian choices before playing with an account." Now the step saves the terms first, then the nickname (`lib/account-first-visit.ts`). If the nickname is refused, the player stays on the step with the message and can try again, and their public name stays the neutral "Player N". If they reload at that point, they are asked only for the nickname. Hikmah's own email accounts are never asked again. Test: `tests/account-first-visit.mjs`.
