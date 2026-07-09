import {
	ACCOUNT_STATUSES,
	CURATOR_APPLICATION_STATUSES,
	EVENT_CATEGORIES,
	EVENT_STATUSES,
	ROLES,
	RSVP_STATUSES,
} from "@avora/shared";
import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { literalUnion } from "./lib/validators";

export const vRole = literalUnion(ROLES);
export const vAccountStatus = literalUnion(ACCOUNT_STATUSES);
export const vEventCategory = literalUnion(EVENT_CATEGORIES);
export const vEventStatus = literalUnion(EVENT_STATUSES);
export const vRsvpStatus = literalUnion(RSVP_STATUSES);
export const vApplicationStatus = literalUnion(CURATOR_APPLICATION_STATUSES);

export default defineSchema({
	...authTables,

	// Extends Convex Auth's users table with Avora's role model.
	users: defineTable({
		name: v.optional(v.string()),
		image: v.optional(v.string()),
		email: v.optional(v.string()),
		emailVerificationTime: v.optional(v.number()),
		phone: v.optional(v.string()),
		phoneVerificationTime: v.optional(v.number()),
		isAnonymous: v.optional(v.boolean()),
		// Avora fields (optional so auth-created docs validate; defaults applied in code
		// and backfilled by migrations:backfillUserDefaults).
		role: v.optional(vRole),
		status: v.optional(vAccountStatus),
		bio: v.optional(v.string()),
	})
		.index("email", ["email"])
		.index("phone", ["phone"])
		.index("by_role", ["role"]),

	events: defineTable({
		title: v.string(),
		description: v.string(),
		category: vEventCategory,
		curatorId: v.id("users"),
		locationName: v.string(),
		locationAddress: v.string(),
		startsAt: v.number(),
		endsAt: v.number(),
		capacity: v.number(),
		priceCents: v.number(),
		coverImageUrl: v.optional(v.string()),
		status: vEventStatus,
		// Denormalized count of "going" + "checked_in" RSVPs, maintained transactionally.
		attendeeCount: v.number(),
	})
		.index("by_status_startsAt", ["status", "startsAt"])
		.index("by_curator", ["curatorId"]),

	rsvps: defineTable({
		eventId: v.id("events"),
		userId: v.id("users"),
		status: vRsvpStatus,
	})
		.index("by_event", ["eventId", "status"])
		.index("by_user", ["userId"])
		.index("by_event_user", ["eventId", "userId"]),

	curatorApplications: defineTable({
		userId: v.id("users"),
		pitch: v.string(),
		status: vApplicationStatus,
		reviewedBy: v.optional(v.id("users")),
		reviewNote: v.optional(v.string()),
	})
		.index("by_user", ["userId"])
		.index("by_status", ["status"]),
});
