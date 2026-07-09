import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireEventManager, requireUser } from "./lib/access";

function activeAttendee(rsvp: Doc<"rsvps">): boolean {
	return rsvp.status === "going" || rsvp.status === "checked_in";
}

async function recountAttendees(ctx: MutationCtx, eventId: Doc<"events">["_id"]) {
	const rsvps = await ctx.db
		.query("rsvps")
		.withIndex("by_event", (q) => q.eq("eventId", eventId))
		.collect();
	const count = rsvps.filter(activeAttendee).length;
	await ctx.db.patch(eventId, { attendeeCount: count });
	return rsvps;
}

/** Join an event — takes a spot if one is free, otherwise joins the waitlist. */
export const join = mutation({
	args: { eventId: v.id("events") },
	handler: async (ctx, args) => {
		const user = await requireUser(ctx);
		const event = await ctx.db.get(args.eventId);
		if (!event || event.status !== "published") {
			throw new ConvexError("This event is not open for RSVPs.");
		}
		if (event.startsAt < Date.now()) {
			throw new ConvexError("This event has already started.");
		}

		const existing = await ctx.db
			.query("rsvps")
			.withIndex("by_event_user", (q) =>
				q.eq("eventId", event._id).eq("userId", user._id),
			)
			.unique();
		if (existing && existing.status !== "cancelled") {
			throw new ConvexError("You are already on the list.");
		}

		const status = event.attendeeCount < event.capacity ? "going" : "waitlisted";
		if (existing) {
			await ctx.db.patch(existing._id, { status });
		} else {
			await ctx.db.insert("rsvps", { eventId: event._id, userId: user._id, status });
		}
		await recountAttendees(ctx, event._id);
		return status;
	},
});

/** Leave an event; the first waitlisted member is promoted into the freed spot. */
export const leave = mutation({
	args: { eventId: v.id("events") },
	handler: async (ctx, args) => {
		const user = await requireUser(ctx);
		const rsvp = await ctx.db
			.query("rsvps")
			.withIndex("by_event_user", (q) =>
				q.eq("eventId", args.eventId).eq("userId", user._id),
			)
			.unique();
		if (!rsvp || rsvp.status === "cancelled") {
			throw new ConvexError("You are not on the list for this event.");
		}
		const wasAttending = activeAttendee(rsvp);
		await ctx.db.patch(rsvp._id, { status: "cancelled" });

		if (wasAttending) {
			const waitlisted = await ctx.db
				.query("rsvps")
				.withIndex("by_event", (q) =>
					q.eq("eventId", args.eventId).eq("status", "waitlisted"),
				)
				.order("asc")
				.first();
			if (waitlisted) await ctx.db.patch(waitlisted._id, { status: "going" });
		}
		await recountAttendees(ctx, args.eventId);
	},
});

/** Curator check-in at the door. */
export const checkIn = mutation({
	args: { rsvpId: v.id("rsvps") },
	handler: async (ctx, args) => {
		const rsvp = await ctx.db.get(args.rsvpId);
		if (!rsvp) throw new ConvexError("RSVP not found.");
		const event = await ctx.db.get(rsvp.eventId);
		if (!event) throw new ConvexError("Event not found.");
		await requireEventManager(ctx, event);
		if (rsvp.status !== "going") {
			throw new ConvexError("Only confirmed guests can be checked in.");
		}
		await ctx.db.patch(rsvp._id, { status: "checked_in" });
	},
});

/** The signed-in user's events (upcoming and past), with RSVP status. */
export const mine = query({
	args: {},
	handler: async (ctx) => {
		const user = await requireUser(ctx);
		const rsvps = await ctx.db
			.query("rsvps")
			.withIndex("by_user", (q) => q.eq("userId", user._id))
			.collect();
		const results = [];
		for (const rsvp of rsvps) {
			if (rsvp.status === "cancelled") continue;
			const event = await ctx.db.get(rsvp.eventId);
			if (!event || event.status === "draft") continue;
			results.push({
				rsvpStatus: rsvp.status,
				id: event._id,
				title: event.title,
				category: event.category,
				locationName: event.locationName,
				startsAt: event.startsAt,
				endsAt: event.endsAt,
				priceCents: event.priceCents,
				coverImageUrl: event.coverImageUrl,
				eventStatus: event.status,
			});
		}
		results.sort((a, b) => a.startsAt - b.startsAt);
		return results;
	},
});
