# Lavern — Handoff

## Current Status
- Working on `main` at `C:\dev\local\lavern` (all phases pushed to `origin/main`).
- Git SSH passphrase prompts fixed globally via Windows OpenSSH (`core.sshCommand` + `gpg.ssh.program`).
- **Completed:**
  - **Standalone output rule** (`src/assembly/assembly-prompts.ts`), **`50,000`-char `Chat` limit** (`src/api/routes/sessions.ts`), **multi-line `<textarea>`** (`ConversationTab.tsx`).
  - **Matter naming & continuation:** `title` + `parentSessionId` on `POST /api/sessions`, `PATCH /api/sessions/:id/title`, **Rename** & **Continue →** in `MyCasesView.tsx` / `DeliveryView.tsx` / `QuickStartView.tsx`.
  - **Step 0b (`v23` Hierarchy DB migration):** `matters_workspace`, `session_chats`, `session_chat_messages`, `session_revisions`, `matter_artifacts`, `matter_tasks` in `src/db/database.ts` + typed CRUD in `src/db/matter-vault.ts`.
  - **Phase 1 / 3:** Matter Vault API routes (`src/api/routes/matter-vault.ts`, registered in `src/api/server.ts`) auto-creating `Records/`, `Redacted/`, `Drafts/`, `PII/` + **All Tools ▾** launcher on `QuickStartView.tsx`.
  - **Phase 2 / 3:** Moved & renamed `Ask the Team` → **`Chat`** (left-most tab in `TabBar.tsx`) with SQLite-backed persistent multi-chat threads (`+ New Chat`, thread pills, auto-save in `ConversationTab.tsx` + `sessions.ts`).
  - **Phase 3 / 3:** Outlook `.ics` task export (`GET /api/matter-vault/:id/tasks/export.ics`) + local AES-256-GCM PII vault & `.docx` hydrator (`scripts/pii-hydrate.ts`, supporting `text`, `date`, `address_block`, `image`).

## Key Paths & Env Vars
- Repo root: `C:\dev\local\lavern` (prepend `C:\Users\Neuland_Mike\node24` to `PATH`)
- Matter Vault: `src/db/matter-vault.ts`, `src/api/routes/matter-vault.ts`, `scripts/pii-hydrate.ts`
- PII passphrase env var: `LAVERN_PII_KEY` (never commit or log values)

## Next Steps
1. Restart backend (`localhost:3000`) and smoke-test naming a matter, `Continue →`, **`Chat`** multi-threads, and **All Tools ▾**.
2. Optionally delete the old `C:\Users\Neuland_Mike\lavern` folder once confirmed everything runs from `C:\dev\local\lavern`.
