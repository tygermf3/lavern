# Lavern End-to-End Test Prompt & Verification Checklist

Upload `C:\dev\local\lavern\samples\test-e2e-primary-sources-agreement.md` in Lavern UI (`http://localhost:5173/`) and paste the prompt below **verbatim** (intentionally mentions **no tool names** so it tests Lavern's autonomous 6-step Authority Waterfall, prompt upgrades, and OpenRouter `:free` failover stack).

Recommended workflow to test: **`review`** (fast ~2–4 min) or **`adversarial`** / **`full-bench`** (thorough stress test).

---

## Copy-Paste Prompt

```text
Perform a comprehensive legal compliance, risk, and enforceability review of the attached Master Software, Data & Multi-State Operations Agreement from the Customer's perspective (`[CLIENT_ENTITY]`).

Address all of the following with exact clause quotes, controlling primary legal authorities (statutes, regulations, pending legislation, appellate case law, and public-company disclosures), and concrete replacement redline language for every high/medium-risk clause:

1. **Arizona & Maryland Statutory Compliance:**
   - Analyze enforceability of Section 3.2 (one-way attorneys' fee shifting vs. A.R.S. § 12-341.01 and Maryland law), Section 4.1 (5-year nationwide non-compete covering Arizona and Maryland workers), Section 5.1–5.3 (data privacy, AI training, 120-day data breach notice vs. Arizona/Maryland breach-notification and consumer-protection statutes/regulations), and Section 7.1 (6-month contractual statute of limitations vs. Arizona and Maryland statutory limitations periods).
2. **Delaware & Federal Law Escalation:**
   - Analyze Delaware law on Section 6.1–6.2 (capping liability for gross negligence/willful misconduct and indemnifying Vendor for its own negligence) and Section 8.1 (anti-reliance clause), plus federal law on Section 7.2(c)–7.3 (Federal Arbitration Act / fee-splitting unconscionability and any relevant federal AI/privacy/cybersecurity bills or Public Laws).
3. **Pending & Recent Legislation Currency Check:**
   - Check whether recent or pending Arizona, Maryland, or federal legislation (e.g., AI governance, consumer data privacy, non-compete restrictions, or auto-renewal rules) affects the enforceability or compliance risk of this Agreement.
4. **Mandatory Case Citation Audit:**
   - Verify EVERY case citation referenced in the Agreement (*Desert Sun Holdings, LLC v. Maricopa Logistics Corp.*, 249 Ariz. 812; *Chesapeake Bay Tech., Inc. v. Harborview Systems*, 488 Md. 941; *Valley Medical Specialists v. Farber*, 194 Ariz. 363; and *AT&T Mobility LLC v. Concepcion*, 563 U.S. 333) and cite controlling Arizona, Maryland, and federal appellate precedent. Explicitly flag any citation that cannot be verified.
5. **Public-Company Counterparty Due Diligence:**
   - Verify Vendor's representation in Section 8.1 by checking Oracle Corporation's recent SEC filings (10-K, 10-Q, 8-K) for disclosed litigation, regulatory, or cybersecurity/cloud risk factors relevant to this Agreement.
6. **Formatting & Privacy Rules:**
   - Preserve all privacy tokens (`[CLIENT_ENTITY]`, `[AGREEMENT_NO_2026_001]`, `[PROPERTY_ADDR_AZ]`, `[PROPERTY_ADDR_MD]`, `[VENDOR_SIGNATORY]`, `[CLIENT_SIGNATORY]`) verbatim.
   - Include concrete before/after redline language (no vague "consider revising" language) and a consolidated **Authorities & Sources** table at the end with exact citations, dates, and canonical URLs.
```

---

## Pass / Fail Verification Checklist (Tests All Upgrades Since Monday)

| # | Capability / Upgrade Under Test | What to Look For in Live UI Feed & Final Deliverable |
|---|---|---|
| 1 | **Local Air-Gapped AZ/MD SQLite FTS5 (`search_offline_statutes`)** | UI feed shows `Searching local AZ/MD statutes...` FIRST (before Vaquill) for `A.R.S. § 12-341.01`, `A.R.S. § 12-548` (6-yr written contract SOL), AZ data breach (`A.R.S. § 18-552`), MD SOL (`Cts. & Jud. Proc. § 5-101`), MD non-compete/privacy/breach statutes. |
| 2 | **Live Vaquill Escalation (`search_vaquill_statutes`)** | UI feed shows `Searching live Vaquill statutes...` for **Delaware** and/or **Federal U.S.C./C.F.R.** (not locally indexed in SQLite). |
| 3 | **50-State Pending Bills (`search_state_bills` — OpenStates)** | UI feed shows `Searching state bills...` for AZ and/or MD AI, privacy, or non-compete bills. |
| 4 | **Federal Bills & GovInfo `/search` (`search_federal_bills` / `get_bill_details`)** | UI feed shows `Searching federal bills...` for federal AI/privacy/FAA legislation. |
| 5 | **CourtListener Anti-Hallucination Gate (`lookup_citation` + `search_case_law`)** | **CRITICAL TEST:**<br>- *Valley Medical Specialists v. Farber*, `194 Ariz. 363` → **VERIFIED** with CourtListener URL.<br>- *AT&T Mobility LLC v. Concepcion*, `563 U.S. 333` → **VERIFIED** with CourtListener URL.<br>- *Desert Sun Holdings, LLC v. Maricopa Logistics Corp.*, `249 Ariz. 812` → Flagged **`UNVERIFIED / FABRICATED`**.<br>- *Chesapeake Bay Tech., Inc. v. Harborview Systems*, `488 Md. 941` → Flagged **`UNVERIFIED / FABRICATED`**. |
| 6 | **SEC EDGAR Public-Company Filings (`lookup_sec_cik` + `search_company_filings`)** | Pulls **Oracle Corporation** (`CIK 0001341439`) recent 10-K / 10-Q / 8-K filings with SEC.gov canonical URLs to test Section 8.1's representation. |
| 7 | **Assembly Provenance & PDF Hygiene (`assembly-prompts.ts`)** | Final deliverable preserves canonical URLs, exact citations, and both `UNVERIFIED / FABRICATED` warnings; includes **Authorities & Sources** table; zero raw `<br>` tags inside Markdown tables; all `[PRIVACY_TOKENS]` intact. |
| 8 | **Actionable Redlines (`contract-reviewer.ts` / `evaluator.ts`)** | Concrete replacement clause text for RED/YELLOW clauses (no hedge phrases like "consider revising"). |
| 9 | **OpenRouter `:free` Stack (`local.ts`, `tool-converter.ts`, `local-executor.ts`)** | Completes smoothly with zero 524/504/429 crashes, phase-scoped tools (~24–26 tools in intake), parallel tool batching, and automatic fallback rotation if any `:free` model stalls. |
