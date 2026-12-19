# Lavern — Handoff

## Current Status
- Working on `main` (merged `feat/legal-mcp-migration` and pushed to `origin/main`; `C:\dev\local\lavern` is the canonical working repo).
- Implemented all 8 primary-source logic upgrades + full prompt-layer alignment:
  1. `LEGAL_CONNECTOR_TOOLS` added to `availableTools` across all 8 workflow templates + legacy orchestrator.
  2. 6-step `AUTHORITY_WATERFALL_PROMPT` injected into `executor.ts`, `local-executor.ts`, `mistral-executor.ts`, `orchestrator.ts`, and legal specialists (`definitions.ts`) — enforces local AZ/MD FTS5 statutes first ($0), live Vaquill escalation, bill checks, CourtListener citation verification, and SEC EDGAR.
  3. Wired tools + expanded `maxTurns` across `evaluator`, `red-team`, `managing-partner`, and all practice/industry specialists.
  4. Upgraded Dissent `gatherEvidence()` (`resolution.ts`), `us-legal.ts` (GovInfo `/search`), `open-us-law.ts` (2-pass BM25 FTS5), and live UI feed (`toolLabels.ts`).
  5. Reworked core prompts to natively use primary-law connectors & preserve provenance/URLs/`UNVERIFIED / FABRICATED` flags: `assembly-prompts.ts`, `evaluator.ts`, `contract-reviewer.ts`, `legal-researcher.ts`, `red-team.ts`, `orchestrator-{review,adversarial,counsel,roundtable,full-bench}.ts`, and `router-prompt.ts`.
  6. Hardened OpenRouter (`local.ts`, `config.ts`, `local-assembler.ts`) with SSE streaming (including `reasoning` deltas), 75s first-token watchdog + automatic `:free` model fallback rotation (`LAVERN_LOCAL_FALLBACK_MODELS`: `nvidia/nemotron-3.5-lightning:free` -> `z-ai/glm-5.3:free` -> `nvidia/nemotron-3.5-super-vl:free`), `AbortSignal` halt cancellation, compact JSON schemas, phase-scoped tools (-73% Turn-1 tool payload), lossless chunk reading, Smart Hybrid Document Loading, rolling stale tool-output compaction, seamless assembly continuation on `finishReason === 'length'` (`49152` maxTokens), deduplicated redlines, strict `lookup_citation`/`lookup_sec_cik` + canonical URL provenance, and localhost polling headroom (`SHEM_RATE_LIMIT_MAX=1000`).
  7. Added `$0` post-assembly **Deterministic CourtListener Citation Sweep + 2-Pass Independent Verifier** (`src/assembly/final-verifier.ts`, wired in `local-assembler.ts`, `config.ts`, `toolLabels.ts`, `.env`: Pass 1 `z-ai/glm-5.3:free` at `32768` maxTokens -> Pass 2 `nvidia/nemotron-3.5-super-vl:free` at `49152`), disabled 5-min stuck-rescue popup (`WorkingView.tsx`), hardened `approval-gate.ts` optional fields + `SHEM_GENERIC_MAX_TURNS=120`, and added E2E test fixture (`samples/test-e2e-primary-sources-agreement.md` + `samples/test-e2e-prompt.md`).
  8. Wired **3-seat OpenRouter `:free` Dissent & Quorum panel** (`src/orchestration/dissent.ts`, `src/providers/local.ts`): `defaultPanel('local')` returns up to 3 distinct seats (`[defaultModel, ...fallbackModels]`) when remote OpenAI-compat is active (keeping 1 seat on local Ollama), with `maxTokens: 16384`, `timeoutMs: 120000`, and `disableFallback: true` so each seat stays pinned.
- Verification: `typecheck` = 0 errors; `vitest` dissent/quorum/panels/resolution = 40/40 passed; live 3-seat OpenRouter Dissent & Quorum smoke test passed (3/3 seats, `err=none`).

## Key Paths & Env Vars
- Repo root: `C:\dev\local\lavern` (run under `C:\Users\Neuland_Mike\node24`)
- Waterfall & connectors: `C:\dev\local\lavern\src\connectors\` (`authority-waterfall.ts`, `open-us-law.ts`, `vaquill.ts`, `courtlistener.ts`, `us-legal.ts`, `state-legislation.ts`, `sec-edgar.ts`)
- Offline dataset & monthly task: `C:\dev\data\open-us-law\` (`open_us_law.sqlite`, `sync_open_us_law.py`, `Lavern-OpenUSLaw-MonthlySync`)

## Next Steps
1. Test a real AZ/MD document review in Lavern UI (`http://localhost:5173/`) with a normal prompt (no tool names needed).
2. Remove the old `C:\Users\Neuland_Mike\lavern` folder once confirmed everything runs cleanly from `C:\dev\local\lavern`.
