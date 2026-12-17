# Lavern — Handoff

## Current Status
- Legal MCP and skills migration complete.
- Added `.agents/` workspace rules (`legal-rigor.md`, `connector-guidelines.md`) and skill (`lavern-legal-ops`).
- Added live native connectors for Congress.gov (`us-legal.ts`) and SEC EDGAR (`sec-edgar.ts`).
- Exposed statutory and corporate filing tools in Shem MCP server (`server.ts`) and wired permissions into `src/agents/definitions.ts`.

## Key Paths & Env Vars
- Workspace root: `C:\dev\local\lavern`
- Workspace rules: `C:\dev\local\lavern\.agents\rules\`
- Workspace skills: `C:\dev\local\lavern\.agents\skills\lavern-legal-ops\`
- Connectors: `C:\dev\local\lavern\src\connectors\` (`courtlistener.ts`, `us-legal.ts`, `sec-edgar.ts`)
- MCP Tools: `C:\dev\local\lavern\src\mcp\tools\` (`case-law.ts`, `statutory-law.ts`, `corporate-filings.ts`)
- Env keys: `CONGRESS_API_KEY`, `GOVINFO_API_KEY`, `SEC_EDGAR_USER_AGENT`, `COURTLISTENER_API_TOKEN`

## Key Decisions / Gotchas
- All connectors follow the read-only contract with 15s timeout, typed `ConnectorError`, and canonical URL provenance.
- Specialist agents (`legal-researcher`, `litigation-partner`, `regulatory-counsel`, `paralegal`, etc.) now have active tool permissions for case law, federal bills, and SEC filings.

## Next Steps
1. Push migration commit to GitHub (`git@github.com:tygermf3/lavern.git`).
2. Run an end-to-end legal research session using `npm run dev` or the Vite UI.
