# Comprehensive Full-Feature E2E Test Pack

## Round 1 — Initial Full-Bench Review
- **Matter Name:** `Full E2E Test 1 — AZ/MD Property Agreement`
- **Workflow / Tier:** `Full Bench`
- **Attach:** `C:\dev\local\lavern\samples\full-e2e-az-md-agreement.md`
- **Prompt:**

Conduct a comprehensive legal review of the attached dual-jurisdiction (Arizona + Maryland) Property Management & Commercial Services Agreement for [CLIENT_NAME].

1. Check Arizona and Maryland statutes using offline primary-law tools first (lockout/self-help eviction, 14-day security deposit return & mandatory itemized statement, Maryland late-fee caps, and summary ejectment notice rules).
2. Verify every case citation live via CourtListener — explicitly flag any citation that cannot be verified as **UNVERIFIED / FABRICATED** rather than inventing a substitute.
3. Analyze the internal conflict between Section 11(a) (unlimited indemnification) and Section 11(b) ($500 liability cap), including Dissent/Quorum resolution if specialists split.
4. Check whether any SEC EDGAR filing/disclosure rules apply to the guarantor representation in Section 16.
5. Preserve all bracketed privacy tokens ([CLIENT_NAME], [COUNTERPARTY_NAME], [PROPERTY_ADDR], [NOTICE_DATE], [COUNTERPARTY_ADDRESS], [SIGNATURE_IMG]) verbatim without wrapping them in backticks.
6. Draft a standalone formal deficiency notice ready to send to [COUNTERPARTY_NAME].

---

## Round 2 — Multi-Round Continuation + Persistent Chat Test
1. Open **My Cases**, click **Rename** on Round 1 to verify renaming persists.
2. Click **Continue →** on Round 1 (loads `PRIOR_MATTER_CONTEXT` automatically — verify the **"Continuing matter"** banner appears).
3. Attach `C:\dev\local\lavern\samples\full-e2e-counterparty-reply.md`.
4. **Prompt:**
   Evaluate the counterparty's Round 2 email reply strictly against our Round 1 baseline. Flag what they conceded, what still violates AZ/MD statutes (30-day deposit retention, 10% MD late fee, $500 cap on indemnity, and continued reliance on the fabricated citation), and draft a concise standalone counter-proposal email with a 14-day response deadline.

---

## Round 3 — Component Spot-Checks
- **`All Tools ▾` launcher:** Open `#/intake`, `#/claw`, `#/agent-docs`, and `#/my-page` from the Quick Start splash screen.
- **`Chat` tab (left-most):**
  1. Click **`+ New Chat`** → create `"Strategy Thread"` → ask *"Change the response deadline in our notice from 14 days to 45 days and summarize the risk."*
  2. Click **`+ New Chat`** → create `"MD Late Fee What-If"` → ask a follow-up question.
  3. Refresh the browser and verify **both saved threads and messages persist** from SQLite.
- **Local PII Hydration test (PowerShell, 100% offline):**
  ```powershell
  Set-Location "C:\dev\local\lavern"
  $env:PATH = "C:\Users\Neuland_Mike\node24;$env:PATH"
  $env:LAVERN_PII_KEY = "test-passphrase-123"
  npx tsx scripts/pii-hydrate.ts init "C:\dev\local\lavern\samples\test-matter-vault"
  ```
