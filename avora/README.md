# Avora

Curated small-group experiences. Members discover and RSVP to events, **curators** host them, and **admins** run the platform.

## Stack

| Piece | Tech |
| --- | --- |
| Mobile app (members + curators) | React Native · [Expo SDK 57](https://expo.dev) · Expo Router |
| Admin portal (web) | [TanStack Start](https://tanstack.com/start) · Vite · served by `Bun.serve` |
| Runtime & package manager | [Bun](https://bun.sh) (workspaces, scripts, dev + prod server) |
| Backend / DB / realtime | [Convex](https://convex.dev) with [Convex Auth](https://labs.convex.dev/auth) (password) |
| Shared types & validation | `@avora/shared` workspace package · Zod |
| Data migrations | [`@convex-dev/migrations`](https://github.com/get-convex/migrations) component |

Monorepo layout (Bun workspaces):

```
avora/
├── apps/
│   ├── mobile/            # Expo app — Explore, My Events, Host (curators), Profile
│   └── admin/             # TanStack Start app — dashboard, members, applications, events
├── packages/
│   ├── shared/            # roles, domain enums, zod schemas, design tokens (theme.ts)
│   └── backend/           # Convex schema + functions + migrations
```

## Roles

Roles are strictly ordered — a higher role can do everything a lower one can (`roleAtLeast` in `@avora/shared`):

- **user** (member) — browse published events, RSVP/waitlist, manage profile, apply to become a curator.
- **curator** — create events (drafts → publish → cancel), see guest lists, check guests in at the door.
- **admin** — everything, plus the admin portal: promote/demote roles, suspend accounts, review curator applications, moderate any event.

New sign-ups start as `user`. Curators are minted by an admin (directly, or by approving an application submitted from the mobile app's Profile tab).

## Getting started

```sh
cd avora
bun install

# 1. Start the backend — first run provisions a dev deployment and prints its URL
bun run dev:backend

# 2. Point the apps at it
cp apps/mobile/.env.example apps/mobile/.env         # set EXPO_PUBLIC_CONVEX_URL
cp apps/admin/.env.example apps/admin/.env.local     # set VITE_CONVEX_URL

# 3. Run the apps
bun run dev:mobile     # Expo dev server (press i / a, or scan with Expo Go)
bun run dev:admin      # http://localhost:5173

# 4. Bootstrap yourself as admin (after signing up in either app)
cd packages/backend
npx convex run seed:promoteAdmin '{"email": "you@example.com"}'

# Optional: demo events
bun run seed
```

Convex Auth needs its keys configured once per deployment — `npx @convex-dev/auth` in `packages/backend` sets `JWT_PRIVATE_KEY`/`JWKS` for you (see the [Convex Auth setup docs](https://labs.convex.dev/auth/setup)).

## Bun everywhere

Bun is the package manager, script runner, and JS runtime for this repo:

- **Admin dev + build** run vite *on the Bun runtime* (`bunx --bun vite`).
- **Admin production** is Bun-native: TanStack Start's build output is a WinterCG
  fetch handler, and `apps/admin/server.ts` serves it with `Bun.serve` (plus
  immutable-cached static assets) — no Node adapter. Deploy is two commands:

  ```sh
  bun run build:admin && bun run start:admin        # or:
  docker build -f apps/admin/Dockerfile --build-arg VITE_CONVEX_URL=... .
  ```

Two pieces necessarily run outside Bun: Expo's Metro bundler is a Node tool
(you still launch it with `bun run dev:mobile`; the app itself runs on device),
and Convex functions execute in Convex's hosted runtime.

## Shared types

- **Domain constants and zod schemas** live in `packages/shared` and are imported by the mobile app, the admin portal, *and* the Convex functions — one source of truth for roles, categories, statuses, and input validation (client-side forms and server-side mutations run the same zod schema).
- **Database types** flow the other way: Convex generates `Doc`/`Id`/`api` types in `packages/backend/convex/_generated`, which both apps consume via the `@avora/backend` workspace package, so every `useQuery(api.…)` result is fully typed end-to-end.

## DB migrations

Convex applies **schema** changes automatically on deploy and rejects deploys whose existing data doesn't validate. **Data** backfills that must accompany a schema change live in `packages/backend/convex/migrations.ts`, powered by the `@convex-dev/migrations` component (batched, resumable, tracked — safe to re-run):

```sh
bun run migrate                                                    # run all migrations, in order
npx convex run migrations:run '{"fn": "migrations:backfillUserDefaults"}'   # run one
```

Conventions:

1. Add a new field as `v.optional(...)`, write the code to tolerate both shapes.
2. Define a numbered migration in `migrations.ts` and append it to the `runAll` list (never delete shipped migrations).
3. Run `bun run migrate` against the deployment; once it's done you can tighten the schema in a follow-up deploy.

## Design

`packages/shared/src/theme.ts` (mirrored by `apps/admin/src/styles.css`) holds every color/spacing/type token; all screens style themselves exclusively from those tokens. They are currently **placeholder** values — the `Avora.dc.html` design-system file from the claude.ai/design project could not be fetched from the build environment, so drop the real tokens into `theme.ts` and the whole product reskins in one change.
