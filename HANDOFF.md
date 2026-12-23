# Lavern — Handoff

## Current Status
- Working on `main` at `C:\dev\local\lavern`.
- Git SSH commit signing + push fixed globally via Windows OpenSSH (`core.sshCommand` + `gpg.ssh.program`).
- **Completed & E2E Verified (Rounds 1, 2 & 3 PASS):**
  - `v23` Hierarchy Matter Vault DB migration (`src/db/database.ts`, `src/db/matter-vault.ts`, `src/api/routes/matter-vault.ts`) — `matters_workspace`, `session_chats`, `session_chat_messages`, `session_revisions`, `matter_artifacts`, `matter_tasks`, auto-created `Records/` `Redacted/` `Drafts/` `PII/`, Outlook `.ics` export.
  - Matter naming, continuation (`parentSessionId` + `PRIOR_MATTER_CONTEXT`), persistent multi-chat `Chat` tab (left-most in `TabBar.tsx`, `+ New Chat`, inline `✎` rename).
  - **Ephemeral Side-Chat (`/btw`)** + per-response **`Move to Main Chat →`** (`POST /api/chats/:chatId/messages`).
  - **`Local Only (Ollama)`** toggle + **live Ollama model dropdown** (`GET /api/ollama/models`, `localModel` in `POST /api/sessions/:id/conversation`). Local-only calls cap context to `20,000` chars & history to last `8` turns (`4,000` chars/turn) without touching cloud/main matter context.
  - **Chat Archive / Restore / Delete**: idempotent `archived` column on `session_chats`, `PATCH /api/chats/:chatId` (`{ title?, archived? }`), `GET /api/sessions/:id/chats?includeArchived=1`, `Show archived (N)` toggle, `Delete` confirmed working.
  - Hierarchy smoke test: Tier A `law` (`db_id: "law"`) live via `hierarchy_hybrid_search`.
  - Backend & frontend `npx tsc --noEmit` both pass (exit code `0`).

## Key Paths & Env Vars
- Repo root: `C:\dev\local\lavern` (Node 24 at `C:\Users\Neuland_Mike\node24`, added to User `PATH`).
- Matter Vault: `src/db/matter-vault.ts`, `src/api/routes/matter-vault.ts`, `scripts/pii-hydrate.ts`.
- Chat & Ollama routes: `src/api/routes/sessions.ts`, `viz/src/delivery/components/ConversationTab.tsx`.
- Offline primary-law DB: `C:\dev\data\open-us-law\open_us_law.sqlite`.
- PII passphrase env var: `LAVERN_PII_KEY` (never commit/log).

## Key Decisions / Gotchas
- Removed hard `409` gate requiring `session.assembledDocument` in `POST /api/sessions/:id/conversation` so archived/follow-up matters can still be chatted with.
- `buildFullContext` intentionally never falls back to `final_output`; check `EDIted SMOKE Large — Follow-Up — Follow-Up` SQLite row if needed.
- Never sync `PII/` to Hierarchy D1.

## Next Steps
1. Build **Living Matter Ledger** (`MATTER_LEDGER.md`) + **per-matter FTS5 / Hierarchy hybrid retrieval** so 100+ document matters never roll off or blow up context.
2. Inspect `EDIted SMOKE Large — Follow-Up — Follow-Up` SQLite row to see why `assembled_document` / `topFindings` were empty during chat hydration.
