# Lavern — Handoff

## Current Status
- Active workspace: `C:\dev\local\lavern`.
- GitHub fork created at `https://github.com/tygermf3/lavern`.
- Remotes configured:
  - `origin`: `git@github.com:tygermf3/lavern.git`
  - `upstream`: `https://github.com/AnttiHero/lavern.git`
- Ready for user interactive terminal SSH passphrase entry / push.

## Key Paths & Env Vars
- Repo root: `C:\dev\local\lavern`
- Frontend: `C:\dev\local\lavern\viz` (port 5173)
- Backend: `C:\dev\local\lavern\src\index.ts` (port 3000)
- Env file: `C:\dev\local\lavern\.env` (`COURTLISTENER_API_TOKEN`, `OPENROUTER_API_KEY`, `LAVERN_PROVIDER`)

## Key Decisions / Gotchas
- Git origin repointed to user SSH remote (`git@github.com:tygermf3/lavern.git`).
- Commits are staged and ready to push to `origin main`.

## Next Steps
1. User enters SSH key passphrase in terminal to sign and push:
   `git commit --amend --no-edit -S; git push -u origin main`
2. Proceed with legal MCP and skills migration.
