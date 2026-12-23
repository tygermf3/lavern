---
trigger: model_decision
description: Architecture, timeout, read-only, secret hygiene, and typed error-handling rules when authoring or modifying Lavern connectors in src/connectors/ or src/mcp/tools/.
---

# Lavern Connector Architecture & Security Guidelines

When writing, refactoring, or integrating connectors in `src/connectors/`:

1. **Read-Only by Design:**
   - External legal connectors must be read-heavy or strictly read-only (search, fetch, citation verify). Never implement write or mutation operations against external legal docket services.
2. **Safe Degradation & Error Handling:**
   - Connectors must never throw uncaught exceptions up to agent executors.
   - Return typed `ConnectorError` objects (`{ error: string }`) with clear diagnostics on timeout, 403, 404, or 429 rate limits.
   - Set defensive request timeouts (default 10,000ms – 15,000ms) with `AbortController`.
3. **Authentication & Secret Hygiene:**
   - Read API keys through `src/config.ts`.
   - Never log, print, or commit API tokens (`COURTLISTENER_API_TOKEN`, `CONGRESS_API_KEY`, `GOVINFO_API_KEY`, etc.).
   - Support anonymous/free-tier fallbacks when the upstream service permits it.
4. **Tool Surface Normalization:**
   - Tools exposed through `src/mcp/tools/` must return clean, markdown-friendly summaries with numbered citations and excerpt snippets for consumption by LLM prompts.
