# Lavern — Handoff

## Current Status
- Working on local branch `feat/legal-mcp-migration` (`main` untouched at `5e8f310`).
- Stage 1 (1,799/1,799 Vitest tests under Node 24), Stage 2 (11/11 connector/MCP/gate checks), and Stage 3 (4/4 live ground-truth audit) all PASSED.
- Added Arizona & Maryland state appellate court guidance (`case-law.ts`), native 50-state legislation connector (`state-legislation.ts` via OpenStates), and Trellis Law AZ/MD trial-court coverage documentation.

## Key Paths & Env Vars
- Workspace root: `C:\dev\local\lavern` (run under `C:\Users\Neuland_Mike\node24`)
- Workspace rules & skill: `C:\dev\local\lavern\.agents\rules\`, `C:\dev\local\lavern\.agents\skills\lavern-legal-ops\SKILL.md`
- Connectors: `C:\dev\local\lavern\src\connectors\` (`courtlistener.ts`, `us-legal.ts`, `state-legislation.ts`, `sec-edgar.ts`)
- MCP Tools: `C:\dev\local\lavern\src\mcp\tools\` (`case-law.ts`, `statutory-law.ts`, `state-legislation.ts`, `corporate-filings.ts`)
- Env keys: `COURTLISTENER_API_TOKEN`, `CONGRESS_API_KEY`, `GOVINFO_API_KEY`, `OPENSTATES_API_KEY`, `LEGISCAN_API_KEY`, `SEC_EDGAR_USER_AGENT`

## Key Decisions / Gotchas
- Always run Lavern and `vitest` under `C:\Users\Neuland_Mike\node24` (matches `better-sqlite3` ABI 137).
- Trellis Law (`trellis-law_mcp`, OAuth-managed at `https://mcp.trellis.law/gemini`) covers all 15 AZ counties (with indexed docs) and all 24 MD jurisdictions for state trial courts & judge analytics via Antigravity.

## Next Steps
1. Optionally test AZ/MD state case law + state bills in the live UI (`http://localhost:5173/`).
2. Merge `feat/legal-mcp-migration` into `main` and push via terminal when ready.
