import { eventInputSchema } from "@avora/shared";
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import {
	currentUser,
	publicUser,
	requireEventManager,
	requireRole,
} from "./lib/access";
import { vEventCategory } from "./schema";

const eventArgs = {
	title: v.string(),
	description: v.string(),
	category: vEventCategory,
	locationName: v.string(),
	locationAddress: v.optional(v.string()),
	startsAt: v.number(),
	endsAt: v.number(),
	capacity: v.number(),
	priceCents: v.number(),
	coverImageUrl: v.optional(v.string()),
};

async function withCurator(ctx: QueryCtx, event: Doc<"events">) {
	const curator = await ctx.db.get(event.curatorId);
	return {
		id: event._id,
		title: event.title,
		description: event.description,
		category: event.category,
		locationName: event.locationName,
		locationAddress: event.locationAddress,
		startsAt: event.startsAt,
		endsAt: event.endsAt,
		capacity: event.capacity,
		priceCents: event.priceCents,
		coverImageUrl: event.coverImageUrl,
		status: event.status,
		attendeeCount: event.attendeeCount,
		spotsLeft: Math.max(0, event.capacity - event.attendeeCount),
		curator: publicUser(curator),
	};
}

/** Upcoming published events for the Explore feed, soonest first. */
export const listPublished = query({
	args: { category: v.optional(vEventCategory) },
	handler: async (ctx, args) => {
		const now = Date.now();
		const events = await ctx.db
			.query("events")
			.withIndex("by_status_startsAt", (q) =>
				q.eq("status", "published").gte("startsAt", now),
			)
			.order("asc")
			.take(100);
		const filtered = args.category
			? events.filter((e) => e.category === args.category)
			: events;
		return await Promise.all(filtered.map((e) => withCurator(ctx, e)));
	},
});

/** Event detail plus the viewer's RSVP status. */
export const get = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, args) => {
		const event = await ctx.db.get(args.eventId);
		if (!event) return null;
		const viewer = await currentUser(ctx);
		let myRsvpStatus = null;
		if (viewer) {
			const rsvp = await ctx.db
				.query("rsvps")
				.withIndex("by_event_user", (q) =>
					q.eq("eventId", event._id).eq("userId", viewer._id),
				)
				.unique();
			if (rsvp && rsvp.status !== "cancelled") myRsvpStatus = rsvp.status;
		}
		return { ...(await withCurator(ctx, event)), myRsvpStatus };
	},
});

/** The signed-in curator's own events, newest start first. */
export const listMine = query({
	args: {},
	handler: async (ctx) => {
		const curator = await requireRole(ctx, "curator");
		const events = await ctx.db
			.query("events")
			.withIndex("by_curator", (q) => q.eq("curatorId", curator._id))
			.collect();
		events.sort((a, b) => b.startsAt - a.startsAt);
		return await Promise.all(events.map((e) => withCurator(ctx, e)));
	},
});

function parseEventInput(args: {
	title: string;
	description: string;
	category: Doc<"events">["category"];
	locationName: string;
	locationAddress?: string;
	startsAt: number;
	endsAt: number;
	capacity: number;
	priceCents: number;
	coverImageUrl?: string;
}) {
	const parsed = eventInputSchema.safeParse(args);
	if (!parsed.success) {
		throw new ConvexError(parsed.error.issues[0]?.message ?? "Invalid event");
	}
	return parsed.data;
}

export const create = mutation({
	args: eventArgs,
	handler: async (ctx, args) => {
		const curator = await requireRole(ctx, "curator");
		const data = parseEventInput(args);
		return await ctx.db.insert("events", {
			...data,
			category: args.category,
			curatorId: curator._id,
			status: "draft",
			attendeeCount: 0,
		});
	},
});

export const update = mutation({
	args: { eventId: v.id("events"), ...eventArgs },
	handler: async (ctx, { eventId, ...rest }) => {
		const event = await ctx.db.get(eventId);
		if (!event) throw new ConvexError("Event not found.");
		await requireEventManager(ctx, event);
		if (event.status === "completed" || event.status === "cancelled") {
			throw new ConvexError("This event can no longer be edited.");
		}
		const data = parseEventInput(rest);
		await ctx.db.patch(eventId, { ...data, category: rest.category });
	},
});

export const publish = mutation({
	args: { eventId: v.id("events") },
	handler: async (ctx, args) => {
		const event = await ctx.db.get(args.eventId);
		if (!event) throw new ConvexError("Event not found.");
		await requireEventManager(ctx, event);
		if (event.status !== "draft") throw new ConvexError("Only drafts can be published.");
		await ctx.db.patch(event._id, { status: "published" });
	},
});

export const cancel = mutation({
	args: { eventId: v.id("events") },
	handler: async (ctx, args) => {
		const event = await ctx.db.get(args.eventId);
		if (!event) throw new ConvexError("Event not found.");
		await requireEventManager(ctx, event);
		if (event.status === "completed") {
			throw new ConvexError("Completed events cannot be cancelled.");
		}
		await ctx.db.patch(event._id, { status: "cancelled" });
	},
});

/** Attendee list for a curator's own event (admins can view any). */
export const attendees = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, args) => {
		const event = await ctx.db.get(args.eventId);
		if (!event) throw new ConvexError("Event not found.");
		await requireEventManager(ctx, event);
		const rsvps = await ctx.db
			.query("rsvps")
			.withIndex("by_event", (q) => q.eq("eventId", event._id))
			.collect();
		const active = rsvps.filter((r) => r.status !== "cancelled");
		return await Promise.all(
			active.map(async (rsvp) => {
				const user = await ctx.db.get(rsvp.userId);
				return {
					rsvpId: rsvp._id,
					status: rsvp.status,
					joinedAt: rsvp._creationTime,
					user: publicUser(user),
				};
			}),
		);
	},
});
