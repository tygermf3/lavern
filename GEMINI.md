# Lavern — Project Rules & Facts

## Runtime & Environment
- **Repo:** `C:\dev\local\lavern` (active feature branch `feat/legal-mcp-migration`; `main` untouched).
- **Node 24 Required:** Always prepend `C:\Users\Neuland_Mike\node24` to `PATH` when running `npm`, `npx`, `tsx`, or `vitest` on Windows PowerShell 5.1.
- **Dev Servers:**
  - Backend API (`http://localhost:3000`): `npx tsx --env-file-if-exists=.env src/index.ts --serve --port 3000`
  - Frontend UI (`http://localhost:5173/`): `npm run dev` in `C:\dev\local\lavern\viz`
- **Offline Primary-Law DB:** `C:\dev\data\open-us-law\open_us_law.sqlite` (AZ/MD FTS5 statutes, `<10ms`, `$0`, synced monthly via `Lavern-OpenUSLaw-MonthlySync`).

## Model & Provider Preferences
- **Stay on `$0 :free` OpenRouter models** unless the user explicitly asks to spend paid credits.
  - Verified `:free` lineup: `nvidia/nemotron-3.5-lightning:free` (primary), `z-ai/glm-5.3:free` (fallback 1 / verifier Pass 1), `nvidia/nemotron-3.5-super-vl:free` (fallback 2 / verifier Pass 2).
  - Avoid slow/rate-limited `:free` models (`nvidia/nemotron-3-ultra-550b-a55b:free`, `recursive/flint-v1.1:free`, `google/gemma-4-*:free`).
- **Keep Mistral intact and functional** in the repo — do not delete Mistral code or configs even if not currently active.
- **Keep non-OpenRouter paths intact** (Anthropic, local Ollama, Mistral). Local Ollama must remain 1-seat for Dissent/Quorum while remote OpenAI-compat uses the 3-seat `:free` panel (`maxTokens: 16384`, `disableFallback: true`).

## UX & Deliverable Preferences
- **No 5-minute "continue / keep waiting" popup:** Keep `showStuckRescue` disabled in `viz/src/working/WorkingView.tsx`.
- **Deliverable format:** User exports and reviews deliverables as `.docx` (not PDF).
- **Reasoning-model token budgets:** OpenRouter `:free` reasoning models count internal reasoning tokens against `max_tokens`; keep generous budgets (`16384` Dissent/Quorum, `32768` Verifier Pass 1, `49152` Assembly & Verifier Pass 2).

## Windows Gotchas
- Never print or commit `.env` secret values.
- `tests/unit/claw-daemon-systemd.test.ts` has 2 pre-existing Linux-path regex failures on Windows (`ExecStart=/...`); unrelated to Lavern logic.
- Avoid multiline `npx tsx -e "..."` strings in PowerShell 5.1; put quick smoke scripts in scratch `.ts` files and call `process.exit(0)`.
