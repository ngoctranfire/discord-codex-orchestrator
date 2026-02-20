# Bootstrap Prompt

Use this prompt in Codex to generate the first implementation:

```text
Create a Bun + TypeScript project for a local-first Discord Codex Orchestrator.

Requirements:
1) Runtime and stack
- Bun runtime
- TypeScript strict mode
- discord.js v14
- SQLite via better-sqlite3 (or Bun SQLite if simpler)
- zod for validation
- biome for lint/format

2) Architecture
- src/index.ts: app entrypoint
- src/discord/bot.ts: Discord client and message routing
- src/core/session-manager.ts: create/list/switch/fork/stop sessions
- src/core/runner.ts: spawn codex-cli in PTY per session and stream output
- src/core/queue.ts: serialize messages per session
- src/db/schema.ts + src/db/store.ts: persistence for sessions/messages/jobs/heartbeats
- src/core/reporter.ts: formats Discord replies with metadata footer

3) Discord command contract
- /new [repo] [branch]
- /list
- /switch [sessionId]
- /fork [sessionId]
- /pause [sessionId]
- /resume [sessionId]
- /stop [sessionId]
- /status [sessionId]
- /ask [sessionId] [prompt]

4) Behavior
- One active PTY process per session
- Parallel sessions allowed, but each session is single-threaded
- Every response footer includes:
  [session:<id>] [runner:<id>] [repo:<name>] [branch:<name>] [cwd:<path>] [status:<state>]
- Persist transcript and state so process restart can recover session list

5) Safety
- repo allowlist from env
- max concurrent sessions from env
- execution timeout per message
- redact secrets from logs (basic token pattern masking)

6) Deliverables
- Complete file scaffold
- package.json scripts: dev, build, typecheck, lint, test
- .env.example with required vars
- README section: local run steps

Implement a minimal but runnable version, with clear TODOs where deeper integrations are needed.
```
