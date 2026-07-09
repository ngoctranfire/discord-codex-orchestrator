/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { ComponentApi } from "@convex-dev/migrations/_generated/component.js";
import type {
	ApiFromModules,
	FilterApi,
	FunctionReference,
} from "convex/server";
import type * as admin from "../admin.js";
import type * as auth from "../auth.js";
import type * as events from "../events.js";
import type * as http from "../http.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_validators from "../lib/validators.js";
import type * as migrations from "../migrations.js";
import type * as rsvps from "../rsvps.js";
import type * as seed from "../seed.js";
import type * as users from "../users.js";

/**
 * A utility for referencing Convex functions in your app's API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
declare const fullApi: ApiFromModules<{
	admin: typeof admin;
	auth: typeof auth;
	events: typeof events;
	http: typeof http;
	"lib/access": typeof lib_access;
	"lib/validators": typeof lib_validators;
	migrations: typeof migrations;
	rsvps: typeof rsvps;
	seed: typeof seed;
	users: typeof users;
}>;
export declare const api: FilterApi<
	typeof fullApi,
	FunctionReference<any, "public">
>;
export declare const internal: FilterApi<
	typeof fullApi,
	FunctionReference<any, "internal">
>;

export declare const components: {
	migrations: ComponentApi<"migrations">;
};
