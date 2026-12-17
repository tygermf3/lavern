# Lavern — Handoff

## Current Status
- Working on local branch `feat/legal-mcp-migration` (`main` untouched at `5e8f310`).
- Live legal connectors active & verified: CourtListener (federal + 50-state appellate), Congress.gov, OpenStates (50-state bills), SEC EDGAR, and **Vaquill Live API** (codified statutes/regulations/court rules).
- **Offline Open US Law SQLite FTS5** active & verified at `C:\dev\data\open-us-law\open_us_law.sqlite` (79,567 AZ & MD sections, 100% air-gapped) with monthly Windows Scheduled Task `Lavern-OpenUSLaw-MonthlySync`.
- `vaquill-mcp` registered globally across Antigravity, Gemini CLI, and LM Studio.

## Key Paths & Env Vars
- Repo root: `C:\dev\local\lavern` (run under `C:\Users\Neuland_Mike\node24`)
- Offline dataset & sync: `C:\dev\data\open-us-law\` (`jurisdictions.json`, `sync_open_us_law.py`, `open_us_law.sqlite`, `register_monthly_refresh.ps1`)
- Connectors: `C:\dev\local\lavern\src\connectors\` (`courtlistener.ts`, `us-legal.ts`, `state-legislation.ts`, `sec-edgar.ts`, `open-us-law.ts`, `vaquill.ts`)
- Env keys: `COURTLISTENER_API_TOKEN`, `CONGRESS_API_KEY`, `GOVINFO_API_KEY`, `OPENSTATES_API_KEY`, `LEGISCAN_API_KEY`, `SEC_EDGAR_USER_AGENT`, `VAQUILL_API_KEY`

## Key Decisions / Gotchas
- Always run Lavern and `vitest` under `C:\Users\Neuland_Mike\node24` (matches `better-sqlite3` ABI 137).
- Add more offline jurisdictions anytime by editing `C:\dev\data\open-us-law\jurisdictions.json` and running `python C:\dev\data\open-us-law\sync_open_us_law.py`.

## Next Steps
1. Test codified AZ/MD statute queries in Lavern UI (`http://localhost:5173/`).
2. Merge `feat/legal-mcp-migration` into `main` and push via terminal when ready.
