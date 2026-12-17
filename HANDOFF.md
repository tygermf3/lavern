# Lavern — Handoff

## Current Status
- Working on local branch `feat/legal-mcp-migration` (`main` untouched at `5e8f310`, unpushed).
- Implemented all 8 primary-source logic upgrades:
  1. `LEGAL_CONNECTOR_TOOLS` added to `availableTools` across all 8 workflow templates + legacy orchestrator.
  2. 6-step `AUTHORITY_WATERFALL_PROMPT` injected into `executor.ts`, `local-executor.ts`, `orchestrator.ts`, and legal specialists (`definitions.ts`) — enforces local AZ/MD FTS5 statutes first ($0), live Vaquill escalation, bill checks, CourtListener citation verification, and SEC EDGAR.
  3. Wired tools + expanded `maxTurns` across `evaluator`, `red-team`, `managing-partner`, and all practice/industry specialists.
  4. Upgraded Dissent `gatherEvidence()` (`resolution.ts`) to pull offline & live statutes alongside case law.
  5. Upgraded `us-legal.ts` to GovInfo `/search` full-text POST API and `open-us-law.ts` to 2-pass weighted BM25 FTS5.
  6. Added all 9 legal tools to live UI feed (`toolLabels.ts`) and hardened PDF table/backtick rules (`assembly-prompts.ts`).
- Verification: `typecheck:all` = 0 errors; Vitest under Node 24 = 121/121 files, 1,799/1,799 tests passed.

## Key Paths & Env Vars
- Repo root: `C:\dev\local\lavern` (run under `C:\Users\Neuland_Mike\node24`)
- Waterfall & connectors: `C:\dev\local\lavern\src\connectors\` (`authority-waterfall.ts`, `open-us-law.ts`, `vaquill.ts`, `courtlistener.ts`, `us-legal.ts`, `state-legislation.ts`, `sec-edgar.ts`)
- Offline dataset & monthly task: `C:\dev\data\open-us-law\` (`open_us_law.sqlite`, `sync_open_us_law.py`, `Lavern-OpenUSLaw-MonthlySync`)

## Next Steps
1. Test a real AZ/MD document review in Lavern UI (`http://localhost:5173/`) with a normal prompt (no tool names needed).
2. Merge `feat/legal-mcp-migration` into `main` and push via terminal when satisfied.
