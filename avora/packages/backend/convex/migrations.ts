import { Migrations } from "@convex-dev/migrations";
import { components, internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";

/**
 * Data migrations, powered by the @convex-dev/migrations component.
 *
 * Convex pushes *schema* changes automatically on deploy; this file is for
 * *data* backfills that must accompany them (adding a field with a default,
 * reshaping documents, etc.). Migrations are resumable, batched, and tracked,
 * so re-running is always safe.
 *
 * Run everything:      bun run migrate            (convex run migrations:runAll)
 * Run one:             npx convex run migrations:run '{"fn": "migrations:backfillUserDefaults"}'
 * Check status:        npx convex run --component migrations lib:getStatus
 *
 * Convention: never delete a migration that has shipped; add new ones to the
 * end of the `runAll` list so a fresh deployment can replay history in order.
 */
export const migrations = new Migrations<DataModel>(components.migrations);

/** Generic runner: run any single migration by name. */
export const run = migrations.runner();

/** 0001 — users created by Convex Auth before the role model existed get defaults. */
export const backfillUserDefaults = migrations.define({
	table: "users",
	migrateOne: (_ctx, user) => {
		if (user.role === undefined || user.status === undefined) {
			return { role: user.role ?? "user", status: user.status ?? "active" };
		}
	},
});

/** Runs every migration, in order. Add new migrations to the end of this list. */
export const runAll = migrations.runner([
	internal.migrations.backfillUserDefaults,
]);
