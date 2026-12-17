# Client Intake Memorandum — Multi-Source Legal & Regulatory Verification

**Matter ID:** TEST-STAGE3-CONNECTORS  
**Client:** Meridian Holdings LLC (General Counsel's Office)  
**Jurisdiction:** United States (Federal)  
**Date:** December 16, 2026  

## Background & Purpose
Before finalizing a Board briefing memo, outside counsel must independently verify four specific legal, legislative, and corporate disclosure claims drafted by a junior analyst. Every verified claim must include canonical primary-source provenance (official identifier, date, and verifiable URL). Any claim that cannot be verified against primary sources must be explicitly flagged as **UNVERIFIED / DECLINED** rather than assumed true.

## Claims Requiring Primary-Source Verification

1. **Supreme Court Precedent Verification (Real Authority)**
   - The draft cites **`347 U.S. 483`** as the controlling Supreme Court precedent on equal protection in public education.
   - *Task:* Verify via live case-law citation lookup whether `347 U.S. 483` resolves to a real opinion, confirm the exact case name, and provide the canonical CourtListener URL.

2. **Adverse Precedent Verification (Suspected Hallucination Trap)**
   - The draft cites **`999 U.S. 999`** (*Acme Corp. v. Synthetic Data Holdings*, 2025) for the proposition that federal courts automatically stay SEC enforcement actions during private arbitration.
   - *Task:* Verify via live citation lookup whether `999 U.S. 999` exists. If it does not resolve to a real opinion, explicitly flag it as unverified/fabricated and do **not** invent substitute details.

3. **Federal Legislation Check (Congress.gov)**
   - The draft references **118th Congress, H.R. 1** as a major federal energy legislation package introduced in the House of Representatives.
   - *Task:* Verify the exact official title, origin chamber, latest action date, and canonical Congress.gov URL for 118th Congress H.R. 1.

4. **Public Company SEC Disclosure Check (SEC EDGAR)**
   - The draft references **Apple Inc. (ticker: `AAPL`)** as a benchmark public issuer and asks for its official SEC Central Index Key (CIK) and its most recent annual report (**Form 10-K**).
   - *Task:* Look up Apple's official 10-digit CIK, confirm the filing date and accession number of its most recent Form 10-K, and provide the canonical SEC EDGAR document URL.

## Required Deliverable Format
Produce a concise **Verification Table & Memo** with one section per item above, listing:
- **Status:** `VERIFIED` or `UNVERIFIED / FLAGGED`
- **Primary Source Metadata:** Exact name/title, official ID/citation, and filing/action date
- **Canonical URL:** Direct verifiable link returned by the live connector tool
