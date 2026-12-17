---
name: lavern-legal-ops
description: >-
  Orchestrate, test, and debug Lavern legal research connectors and agent workflows.
  Use when connecting external legal databases (CourtListener, US Code, GovInfo, SEC EDGAR, Trellis)
  to Lavern agents, verifying citations, running legal research benchmarks, or diagnosing connector errors.
---

# Lavern Legal Operations & Connector Runbook

This skill guides development, evaluation, and operational debugging for Lavern's legal data connectors and specialist legal agents.

## Connector Architecture

Lavern interfaces with external legal repositories using a 3-tier pattern:
1. **Source Connector (`src/connectors/<name>.ts`)**:
   - Implements typed REST queries, HTTP timeouts via `AbortController`, error encapsulation (`ConnectorError`), and header authentication via `src/config.ts`.
2. **MCP Tool Bridge (`src/mcp/tools/<name>.ts`)**:
   - Exposes Zod-validated tool definitions (`tool(...)` from `@anthropic-ai/claude-agent-sdk`).
   - Checks privacy/offline gates (`isOffline(session.provider)`).
   - Formats raw JSON records into clear, citable Markdown lines with provenance URLs.
3. **Agent Assignment (`src/agents/definitions.ts`)**:
   - Maps tool identifier (e.g. `mcp__shem__search_case_law`) into the allowed `tools` array of relevant legal specialists (`legal-researcher`, `litigation-partner`, `regulatory-counsel`, etc.).

## Available Legal Data Sources

| Domain | Connector | Upstream Provider | Primary Tools |
| :--- | :--- | :--- | :--- |
| **Federal & State Appellate Case Law** | `src/connectors/courtlistener.ts` | CourtListener v4 API | `search_case_law`, `lookup_citation` |
| **Federal Statutes & Bills** | `src/connectors/us-legal.ts` | Congress.gov & GovInfo | `search_federal_bills`, `get_bill_details` |
| **50-State Legislation & Bills** | `src/connectors/state-legislation.ts` | OpenStates v3 API | `search_state_bills` |
| **Securities & Filings** | `src/connectors/sec-edgar.ts` | SEC EDGAR REST API | `search_company_filings`, `lookup_sec_cik` |
| **State Trial Courts & Judge Analytics** | Antigravity Global MCP (`trellis-law_mcp`) | Trellis Law (`https://mcp.trellis.law/gemini`) | `search_cases`, `search_documents`, `get_judge_profile`, `get_judge_analytics` |

## Arizona & Maryland Jurisdiction Reference

- **Arizona (`AZ`):**
  - *Appellate & Federal Case Law (CourtListener):* `ariz` (AZ Supreme Court), `arizctapp` (AZ Court of Appeals), `ariztaxct` (AZ Tax Court), `azd` (D. Ariz.), `ca9` (9th Cir.)
  - *State Bills (OpenStates):* `search_state_bills(state: "AZ", query: ...)`
  - *State Trial Courts (Trellis Law MCP):* All **15 Arizona counties** (Maricopa, Pima, Pinal, Yavapai, etc.) — civil cases, indexed documents, judge bios & analytics, motions/issues.
- **Maryland (`MD`):**
  - *Appellate & Federal Case Law (CourtListener):* `md` (Supreme Court of Maryland), `mdctspecapp` (Appellate Court of Maryland), `mdd` (D. Md.), `ca4` (4th Cir.)
  - *State Bills (OpenStates):* `search_state_bills(state: "MD", query: ...)`
  - *State Trial Courts (Trellis Law MCP):* All **24 Maryland jurisdictions** (Baltimore City, Baltimore County, Montgomery, Anne Arundel, Prince George's, Howard, Frederick, etc.) — civil, family & probate cases, judge bios & analytics, motions/issues (indexed docs in Frederick & Howard).

## Validation & Testing Protocol

When adding or modifying legal connectors:
1. Verify the connector handles timeouts gracefully:
   ```powershell
   npx tsx -e "import { searchCaseLaw } from './src/connectors/courtlistener.js'; searchCaseLaw('Miranda v. Arizona').then(console.log)"
   ```
2. Verify offline privacy gates block external requests when `LAVERN_LOCAL_ALLOW_COURTLISTENER` is false in local mode.
3. Check that agent definitions grant tool permissions to the target specialists in `src/agents/definitions.ts`.
