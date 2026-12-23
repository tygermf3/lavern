# Lavern — Handoff

## Current Status
- Working on `main` at `C:\dev\local\lavern`.
- **Completed & E2E Verified (Working Memory + Forensic Audit Waves 1, 2 & 3):**
  - **100+ Doc Working Memory (`src/db/matter-memory.ts`, `src/api/routes/matter-memory.ts`):** Full `.pdf`/`.docx`/`.doc`/`.rtf`/`.html`/`.md`/`.txt`/`.csv`/`.json` ingestion via `parseDocument()`, `SMAC-L1` prompt-injection sanitization, `<source_document>` delimiters, configurable/unlimited caps (`LAVERN_MAX_INGEST_FILES`, `LAVERN_MAX_INGEST_BYTES`, `LAVERN_LEDGER_MAX_DOCS`), Redex `*-RD.md` `'redacted-bundle'` tagging, auto-indexing of uploaded session docs / deliverables / revisions / derivatives, and live `MATTER_LEDGER.md` sync.
  - **Matter Vault & Working Memory UI (`viz/src/delivery/components/MatterVaultPanel.tsx`, `ConversationTab.tsx`):** `Vault & Memory (N)` drawer in `Chat` tab for creating/linking Matter folders (`Records/`, `Redacted/`, `Drafts/`, `PII/`), 1-click `Sync Folder (PDF/DOCX/MD)`, inline note indexing, BM25 + Hierarchy Law test search, `MATTER_LEDGER.md` viewer, and Deadlines + Outlook `.ics` export.
  - **Wave 1 Privacy & Hydration Fixes:** Strict `http://localhost:11434/v1` Ollama routing (`Local Only` never leaks to OpenRouter; `:cloud` tags kept listed; cloud OpenRouter chats no longer capped at `20k` chars), Chat thread auto-load & session-switch reset, persistent SQLite `session_revisions` (revising archived sessions works!), honest archive statuses + startup recovery, ancestor deliverable fallback, 100% in-memory `JSZip` `scripts/pii-hydrate.ts` (`list`/`set`/`import`/`hydrate`/`verify` + split-run coalescing), and removed `20` duplicate `*- Copy.ts` / `made chg.ts` files.
  - **Wave 3 Specialist Hub & Redex Bridge (`src/connectors/hierarchy-law.ts`, `src/mcp/tools/hierarchy-law.ts`):** Wired `search_hierarchy_law` (`C:\dev\hierarchy\data\work\index.db` + `db\law\law.db`, `$0`, `<10ms`, zero egress) into Step 1 of the Authority Waterfall and updated `C:\dev\local\redex-engine\HANDOFF.md`.

## Key Paths & Env Vars
- Repo root: `C:\dev\local\lavern` (Node 24 at `C:\Users\Neuland_Mike\node24`).
- Vault, Memory & Hierarchy: `src/db/matter-vault.ts`, `src/db/matter-memory.ts`, `src/connectors/hierarchy-law.ts`, `viz/src/delivery/components/MatterVaultPanel.tsx`, `scripts/pii-hydrate.ts`.
- Env vars: `LAVERN_PII_KEY` (never log/commit), `HIERARCHY_WORK_DIR`, `LAVERN_MATTER_VAULT_ROOTS`, `LAVERN_MAX_INGEST_FILES`, `LAVERN_LEDGER_MAX_DOCS`, `LAVERN_HIERARCHY_PUBLISH_ENABLED` (default `false`).

## Key Decisions / Gotchas
- Keep `:cloud` / `-cloud` models listed in the Ollama model dropdown.
- Never index, sync, or commit `PII/` (`**/PII/` and `tokens.enc` enforced in `.gitignore`).

## Next Steps
1. Restart backend (`:3000`) and frontend (`:5173`) dev servers to load the new Working Memory, `Vault & Memory` UI drawer, and Hierarchy `law` connector.
2. Optionally seed `kb_documents` (`scripts/seed-knowledge-base.ts`) or custom firm playbooks if desired alongside Hierarchy Tier A `law.db`.
