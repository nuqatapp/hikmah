# Hikmah history

Why things work the way they do. These are records from the time they were written, so names, versions and numbers can be out of date. For how Hikmah works today, read [ARCHITECTURE.md](ARCHITECTURE.md), [OPERATIONS.md](OPERATIONS.md) and [DEPLOYMENT.md](../DEPLOYMENT.md).

| When | What happened |
| --- | --- |
| September 2026 | Hikmah moved to Next.js on Netlify, with the game backend and a new, empty database on Supabase. Puzzles grew from 80 to about 900 |
| 13 November | Privacy rules: terms and guardian questions, download and delete my data |
| 14 to 22 November | Own email sending, email links that work in any browser, robot check, limits on new games |
| 27 November | Error reports, the Health tab, and the brand kit |
| 29 to 30 November | One public name per player, private rooms with six-letter codes, invite links, new Settings |
| 1 to 5 December | Clean photos, difficulty levels, nine-round matches, Play again |
| 26 December | Stricter passwords, plain privacy words, fees page removed, old backend retired, this documentation |

## Release records, newest first

## Room code guessing (`2026-12-05-code-limit`)

No database change. Joining by code and previewing an invitation count each wrong code per player, 30 an hour, then answer 429 with `Retry-After` until the hour turns. Only misses count, so joining real rooms is never limited. The counter lives in `site_settings` under `guard:<date>:code-miss:<hour>:<digest>`; the digest is of the account, never the id itself, and the daily maintenance run prunes the keys with the other guards.

## Two minutes to reconnect (`2026-12-04-away-two-minutes`)

No database change. The 30 second rule from `2026-12-04-match-rules` was too tight for phones, which stop polling when the screen locks or another app is opened. A player whose screen has been silent is now removed after **2 minutes** of play. Once a player has been silent for 10 seconds, everyone at the table sees who it is and a countdown to their removal. Nobody, host included, can put another player out: removal is automatic only.

## Difficulty (`2026-12-04-difficulty`, migration `20261204090000_content_difficulty`)

Every puzzle has a difficulty: 1 easy, 2 medium, 3 hard. A game is dealt from easy to hard (5 rounds: 1 1 2 2 3; 10 rounds: 1 1 1 1 2 2 2 3 3 3), still preferring puzzles the player has not met. Each puzzle shows its level.

The migration is additive: it adds `content.difficulty` with default 2 and a range check, then sets a first estimate by size, because there is not enough play history to measure. Missing Letters goes by the length of the missing word, Cryptogram by its number of letters, with lower steps for Arabic. Multiple Choice has nothing to measure and stays medium. The puzzle editor in `/admin` has a Difficulty field; "Automatic" re-estimates by size.

Order: apply the migration first, then deploy the backend. The earlier backend ignores the column, and this backend's puzzle editor needs it. Rollback: redeploy the previous backend; the column can stay.

The estimate is rough. A short rare word reads as easy and a long common one as hard. Correct levels in `/admin` as you notice them; once puzzles have enough attempts the level can be measured from how often they are solved.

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

## Remove photo (`2026-12-03-remove-photo`)

No database change. Settings has a Remove photo button: the avatar upload endpoint accepts `remove=1`, clears `profiles.avatar` and deletes the stored file once the change commits. Against an older backend the button answers with the "Choose an image" message and changes nothing, so deploy the backend before or with the frontend.

## Leaving a match forfeits it (`2026-12-03-leaver-forfeit`)

No database change. A player who leaves a multiplayer match before it finishes keeps the rounds already won on the scoreboard but cannot take the match: the room state marks them `forfeited` and lists them after the players who stayed, and the match-win count on profiles and player cards ignores them. Leaving the results screen after the match has finished is not a forfeit. The result heading is personal: "You win!" for the winner, "<name> wins." for everyone else.

Match wins are counted when read, so matches already played are re-counted under this rule as soon as the backend is live. A past match won by someone who left early no longer counts for them.

## No account ids to other players (`2026-12-03-public-ids`)

No database change. An account id contains the Supabase login id, so it is no longer sent to anyone but its owner and administrators. The leaderboard, which guests can read, returns a `rank` and no id. Inside a room, players, host and round winners are named by a label derived from the room and the account (`publicId` in `lib/game/service.ts`): stable for that table, different at every other table, and not reversible. The player card is requested by that label. A player's own profile and the admin screens still carry real ids, because banning and support need them.

Open tabs keep working through the release: the play screen treats ids as opaque and picks up the labels on its next poll.

## Repeat guess (`2026-12-03-repeat-guess`)

No database change. In Missing Letters and Cryptogram a wrong guess is stored in `attempts.answer` as `<count>:<what was guessed>`, so the identical answer sent again costs nothing. Older rows hold the count alone and read the same way. After a rollback to an earlier backend, a round in progress with a new-style row would read as zero guesses used; finished rounds are unaffected.

## One public name (`2026-12-02-one-name`)

No database change. The display name is the only public name. `profiles.username` stays in the database with its stored values, and the backend no longer reads or writes it: it is gone from the profile form, the player card, the room-player response and the admin player list. A player's own data export still includes the stored value.

The backend release went live on 3 December 2026, so the profile form no longer sends a username at all.

## Avatar privacy (`2026-12-01-avatar-privacy`)

No database change. Photos are cropped in the browser to a 512x512 WebP (JPEG where the browser cannot write WebP), so the original file never leaves the device. The backend then rebuilds every upload from its picture data alone (`lib/game/avatar-image.ts`): EXIF including GPS, XMP, ICC profiles, comments and trailing bytes are dropped, anything larger than 512x512 is refused, and the rebuilt file is checked again before it is stored. `node tests/avatar-privacy.mjs` covers this.

Release order: deploy the backend first, then the frontend. An older frontend against the new backend can only upload photos that are already 512x512 or smaller; larger ones get a clear bilingual message until the page is reloaded.

Avatars stored before this release were saved byte for byte. After the backend is live, clean them once from a trusted machine:

1. `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/reprocess-avatars.mjs` reports how many files need cleaning and changes nothing.
2. Add `--apply` to rewrite them. Each file keeps its path and format, is turned upright, scaled to fit 512x512 and read back to confirm it is clean. Clean files are skipped, so it is safe to run again.
3. Run step 1 once more and confirm `pending` and `failed` are both 0. Browsers may show a cached copy for up to a day.

The service-role key is used only in that shell. Do not add it to Netlify or commit it.

## Account, profile and invites (30 November 2026)

Three phases, none with a database change. Phase 1 (Settings hub, change password and email, header account menu) is frontend only. Phase 2 (`2026-11-29-player-card`, production version 6 from commit 9f0d8b1) adds the `room-player` action, which answers only for members of the same room. Phase 3 (`2026-11-30-invites`) makes rooms invite only: the `lobby` action serves no rooms, new codes are six characters from `ACDEFGHJKLMNPQRTUVWXY34679`, older eight-character codes still join, and `/j/CODE` opens a join card for signed-in friends. Deploy the backend before the frontend for phases 2 and 3; a frontend ahead of it only shows an error on the card. Rollback for any phase is a Netlify republish plus redeploying the previous entry file.

In Supabase Authentication, turn on the setting that requires the current password when updating it: the Settings form already sends it, and without the setting the check is enforced only in the browser. Install `supabase/templates/email-change.html` as the hosted Change email address template (suggested subject: `Confirm your Hikmah email change / تأكيد تغيير بريد حكمة`); a frontend deployment does not apply it. Its link opens `/auth/confirm` with `type=email_change`, so the change can be confirmed in any browser and the confirming browser is never signed in. Until it is installed, the default hosted link keeps working: it returns through `/auth/callback?next=/settings?email=check`, and a return without a usable code (another browser, the first of two confirmations, an expired link) shows an explanation in Settings or on the sign-in page instead of a sign-in error. Test both addresses with a real inbox after any template change.

## Backend releases of 27 and 29 November 2026

The 27 November 2026 release followed these steps: candidate version 7 and production version 3 from commit 14df003.

Release `2026-11-29-leaderboard-2` adds two things that only take effect once the Edge Function is deployed: the leaderboard lists verified, unsuspended accounts only (the 12 leftover `multiplayer-test-20260919-*` fixture profiles and any other unlinked profile no longer rank; nothing is deleted), and the `email-guard` resource that caps confirmation and password-reset emails at 5 an hour per visitor and 3 an hour per address. The matching frontend is safe ahead of the backend: the board is simply unfiltered and email requests are sent without the cap until the function is live.

Release `2026-11-29-names` makes display names unique. Order matters: apply migration `20261129200000_unique_display_names` first (additive; the previous backend ignores the new `name_key` column), then deploy the Edge Function. The backend writes `name_key` on every profile insert and update, so deploying it before the migration breaks account creation. The migration renames nobody: for each existing name one profile keeps the claim (verified accounts first, then the oldest) and any other profile with that name must choose a different one the next time it saves its profile. A new account whose name is held gets the next free numbered variant, for example `Aroja 2`, and the sign-up form reports a taken nickname before the email is sent. Never merge accounts by nickname.

Released 29 November 2026: migration `unique_display_names` applied, then candidate version 10 and production `hikmah-api-integrity` version 5 from commit 759dea2 (same bundle hash), verified on Deploy Preview 24 and on the production domain. Rollback: redeploy the entry file with commit d5e3b07 (`2026-11-29-multigame`); the `name_key` column can stay.

## Signup protection rollout

The production release includes migration `20261122181220_require_verified_email_signup`. Apply it before enabling the Supabase **Before User Created** hook. The migration installs the function and its grants. Enabling the hook is a separate Auth dashboard action.

The signup route needs the matching backend's `signup-guard` resource. The older frontend also omits the client identifier required by the new game-creation limiter. Stage the matching backend alongside the current endpoint and switch the production frontend and its backend URL together, or use a coordinated maintenance window. Verify a fresh guest game and a disposable email signup on the production domain before enabling the hook. Then check email delivery, confirmation, return to the original invite, and a two-account match on the published site. Keep the older endpoint available until those checks are complete.

## SMTP activation and real-token format fix

The three required DNS records were saved in Namecheap. Public DNS matches every provider value; the website addresses, www CNAME and root mail forwarding match the before-change snapshot. Resend now reports the domain Verified and Forge Ready. Open/click tracking is not configured. The default opportunistic recipient TLS policy remains; an encrypted-only policy was not enabled because the owner did not choose that availability tradeoff.

Supabase custom SMTP is enabled with `smtp.resend.com:465`, username `resend`, sender `noreply@auth.hikmahgame.com` and name `Hikmah / حكمة`. Its key is sending-only and restricted to this domain. No key is in source, reports or local files; the temporary clipboard and runtime variable were cleared. Supabase raised the email limit to 30/hour; the provider's own quota still applies. Both hosted email templates were replaced and their complete saved source was compared with the prepared HTML after reloading the editor. The first new signup request was accepted and the owner received the new-format link.

That real link exposed a validator error: Supabase hashes can carry a `pkce_` prefix, which the hex-only landing/POST validators rejected. The shared bounded URL-safe validator now keeps the opaque hash unchanged and delegates authenticity/expiry to Supabase. Runtime checks cover prefixed signup/recovery tokens without an originating-browser cookie, malformed hashes, upstream rejection, scanner GETs, replay and redirect isolation. Finish real confirmation/reset verification before declaring the email work complete. Public privacy wording now names Resend and its actual sending/storage locations, with its own updated date. The removed registration-status disclaimer must not be reinstated or replaced with an invented registration number.

## Final multiplayer and erasure verification

Both approved QA emails were confirmed. Six real production multiplayer matches completed 30 rounds across every game/language combination. Identical puzzle, host/start, concurrent-answer, duplicate-submit, final-score and saved-balance checks passed. PostgreSQL verification found one correct attempt and one winner award for each of the 30 rounds. A QA assertion initially expected internal wallet IDs in the readable export; that assertion was corrected to the actual minimal export fields and independently checked against the database.

Both disposable accounts were then erased through the live API. Auth/provider cleanup completed, old sessions became guests and the uploaded avatar returned 404. SQL found no remaining QA Auth/profile/consent/attempt/wallet/membership/host/winner identifiers; all 13 unlinked legacy profiles remained. The disclosed minimal completed-erasure status records remain for 30 days. Local QA passwords and cookies were cleared.

The owner created a Resend account and opened the pending `auth.hikmahgame.com` domain. The displayed sending region is Tokyo. Its actual required DNS records are one DKIM TXT and two CNAMEs; use the current dashboard values, not a generic older SPF/MX example. DNS and SMTP/template activation remain pending. Do not overwrite root website or mail-forwarding records. The essential-storage notice now occupies normal page flow so it cannot cover sign-in errors, buttons or keyboard focus.

## Verified production release, 14 November 2026

PR 1 was merged as `100075aa04977acbd4bd964eecfa7d1e25822118`. Production Netlify deploy `6af838813e093aa947978cae` published at 13:32 Saudi time; the matching production `hikmah-api` became version 4 with the same compiled candidate digest and response version `2026-11-14-privacy-2`. Sixty production solo rounds passed across all three games and both languages. The live security suite and signed-in account consent/reward/export/avatar checks passed. The owner confirmed the newest QA email; password sign-in verified the account after its cross-browser PKCE callback failed. Real two-account multiplayer remains pending email capacity.

Netlify registered `privacy-maintenance` for `0 3 * * *` (06:00 Saudi time); this proves registration, not a completed scheduled run. Production proxy and scheduled function both have the existing Functions-scoped backend URL/token. Deployment metadata reports Netlify functions in `us-east-2`; Supabase is Frankfurt. The Supabase organization is currently Free, and the owner reports no outside backups/exports. Current plan documentation provides no automatic daily backups for Free and lists one-day API/database log retention; confirm actual dashboard changes before relying on these defaults. Do not describe backups as guaranteed. Preserve all 13 unlinked legacy profiles.

The latest Supabase security advisor reports leaked-password protection disabled. This optional provider feature requires Pro or above; do not incur an upgrade without the owner's decision. The owner chose not to upgrade (15 December 2026). Instead the password rule is stricter on the Free plan: at least 8 characters with at least one English letter (A to Z) and one number (0 to 9). The rule lives in one file, `lib/password-rules.ts`, which the sign-up route, the sign-up and reset form and the account password change all use. The matching Supabase setting is Authentication > Sign In / Providers > Email: Minimum password length 8, Password requirements "Letters and digits". If either side changes, change the other in the same release, and ship the app text before tightening Supabase so players never see an old message. This still does not replace provider-enforced compromised-password checks. Custom SMTP remains necessary; a retry again hit the sending limit.

## The move in September 2026

The converted frontend is live at https://hikmah-wisdom-games.netlify.app. On 2026-09-19, all eight pages and live guest gameplay passed verification: 80 puzzles loaded, a solo answer was saved, and guest multiplayer and forged identity were rejected. The backend credential remains marked as a secret. Email delivery, Google provider configuration and owner-account linking remain pending. The existing ChatGPT Site remains on its previous deployment; the historical `.openai/hosting.json` is not used by the standard Next.js build.

The original Supabase backend was checked with temporary accounts for saved answers and balances, duplicate reward prevention, a simultaneous multiplayer winner, history/leaderboard queries, and avatar upload/download/account deletion. The full live test matrix did not complete because some remote test requests exceeded MCQ round deadlines. The 90-round local game regression suite passed. Real email delivery and Google OAuth require provider configuration and end-to-end verification.

- Standard Next.js production build with the explicit Netlify Next.js adapter.
- All eight page routes return HTTP 200.
- The live game API loads all 80 puzzles and saves a correct guest solo answer.
- Forged client identity remains unsigned; guests cannot create multiplayer rooms or read account profiles.
- The temporary test room was removed. The existing real player profile, administrator assignment, puzzles, and HR balances were preserved.
- Netlify scanned 145 deployed files and reported no secret matches.
- Earlier local verification passed 90 game rounds, guest runtime checks, and mocked authentication security tests. Real provider sign-in and authenticated multiplayer still need end-to-end verification after provider setup.

### Why the backend key is set up this way

The owner requires the credential to remain marked as a secret and chose the Free-plan option with Builds, Functions, and Runtime scopes. HIKMAH_BACKEND_TOKEN was configured with Contains secret values enabled, a production-only value, and those three scopes. Post processing is excluded. Do not replace this with an unmarked variable, put it in source, or give it a NEXT_PUBLIC_ name.

The active dedicated credential is netlify-production-20260919. Older unused Netlify credentials from September 17 and 18 were revoked. The production game API was verified again after revocation. Existing Sites credentials were not changed.

Netlify Free includes Secrets Controller. Restricting scopes to Functions only is a separate Pro/Enterprise feature; do not require a paid upgrade for masking itself. No plan upgrade was made.

The Netlify connector may report "upserted" even when an underlying create request fails. Use a new deployment and live runtime checks to verify changes. Earlier attempts using all scopes included prohibited Post processing; granular Functions-only or Builds/Functions attempts did not establish a working connection. The approved three-scope masked configuration resolved the live connection.
