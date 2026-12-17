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
| **Case Law** | `src/connectors/courtlistener.ts` | CourtListener v4 API | `search_case_law`, `lookup_citation` |
| **Statutes & Bills** | `src/connectors/us-legal.ts` | Congress.gov & GovInfo | `search_statutes`, `search_bills` |
| **Securities & Filings** | `src/connectors/sec-edgar.ts` | SEC EDGAR REST API | `search_sec_filings`, `get_company_filings` |

## Validation & Testing Protocol

When adding or modifying legal connectors:
1. Verify the connector handles timeouts gracefully:
   ```powershell
   npx tsx -e "import { searchCaseLaw } from './src/connectors/courtlistener.js'; searchCaseLaw('Miranda v. Arizona').then(console.log)"
   ```
2. Verify offline privacy gates block external requests when `LAVERN_LOCAL_ALLOW_COURTLISTENER` is false in local mode.
3. Check that agent definitions grant tool permissions to the target specialists in `src/agents/definitions.ts`.
