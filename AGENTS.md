<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Working on Hikmah

- Read `README.md` and `docs/ARCHITECTURE.md` before changing code. "I want to change something" in the README says which files go together.
- Merging into `main` publishes the live site. Never merge without the owner's yes.
- `supabase/functions/hikmah-api/index.js` is built. Edit `backend/`, `lib/game/` or `db/`, then run `pnpm run build:backend`.
- Every text a player sees needs English and Arabic.
- Keep the one-line comment on each file, main function and component true. When a rule or a screen changes, update the README and the floor plan in the same change.
- The repository is public: no keys, private addresses or player details in code, comments, tests or guides.
