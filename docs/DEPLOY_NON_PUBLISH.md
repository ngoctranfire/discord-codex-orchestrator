# Deploy Without Publishing

Use this when you want others to run the orchestrator from source without publishing to npm.

## 1. Clone and install

```bash
git clone <your-repo-url>
cd discord-codex-orchestrator
bun install
```

## 2. Bootstrap local runtime config

```bash
bun run setup
```

This creates/updates:
- `.env`
- `config/repos.local.json`

## 3. Configure secrets and allowlist

Edit `.env`:
- Set `DISCORD_TOKEN`
- Set `DISCORD_APP_ID`
- Optionally set `DISCORD_GUILD_ID` for immediate guild command registration

Edit `config/repos.local.json`:
- Add absolute paths for repos users are allowed to run

## 4. Run

Source mode:
```bash
bun run start
```

Built mode:
```bash
bun run start:dist
```

## Notes

- `package.json` remains `private: true`, so collaborators deploy from git instead of npm.
- `config/repos.local.json` is gitignored to avoid leaking machine-specific paths.
