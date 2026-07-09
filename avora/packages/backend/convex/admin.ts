import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { publicUser, requireRole, roleOf } from "./lib/access";
import { vAccountStatus, vRole } from "./schema";

/** Dashboard stats for the admin portal. */
export const overview = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, "admin");
		const [users, events, pendingApplications] = await Promise.all([
			ctx.db.query("users").collect(),
			ctx.db.query("events").collect(),
			ctx.db
				.query("curatorApplications")
				.withIndex("by_status", (q) => q.eq("status", "pending"))
				.collect(),
		]);
		const now = Date.now();
		return {
			totalMembers: users.length,
			curators: users.filter((u) => roleOf(u) === "curator").length,
			admins: users.filter((u) => roleOf(u) === "admin").length,
			suspended: users.filter((u) => (u.status ?? "active") === "suspended").length,
			publishedEvents: events.filter((e) => e.status === "published").length,
			upcomingEvents: events.filter(
				(e) => e.status === "published" && e.startsAt >= now,
			).length,
			totalEvents: events.length,
			pendingApplications: pendingApplications.length,
		};
	},
});

export const listUsers = query({
	args: { role: v.optional(vRole) },
	handler: async (ctx, args) => {
		await requireRole(ctx, "admin");
		const users = args.role
			? await ctx.db
					.query("users")
					.withIndex("by_role", (q) => q.eq("role", args.role))
					.collect()
			: await ctx.db.query("users").collect();
		return users
			.filter((u) => !u.isAnonymous)
			.sort((a, b) => b._creationTime - a._creationTime)
			.map((u) => ({
				id: u._id,
				name: u.name ?? "(no name)",
				email: u.email ?? "",
				role: roleOf(u),
				status: u.status ?? "active",
				joinedAt: u._creationTime,
			}));
	},
});

export const setRole = mutation({
	args: { userId: v.id("users"), role: vRole },
	handler: async (ctx, args) => {
		const admin = await requireRole(ctx, "admin");
		if (admin._id === args.userId && args.role !== "admin") {
			throw new ConvexError("You cannot demote yourself.");
		}
		const user = await ctx.db.get(args.userId);
		if (!user) throw new ConvexError("User not found.");
		await ctx.db.patch(args.userId, { role: args.role });
	},
});

export const setAccountStatus = mutation({
	args: { userId: v.id("users"), status: vAccountStatus },
	handler: async (ctx, args) => {
		const admin = await requireRole(ctx, "admin");
		if (admin._id === args.userId) {
			throw new ConvexError("You cannot suspend yourself.");
		}
		const user = await ctx.db.get(args.userId);
		if (!user) throw new ConvexError("User not found.");
		await ctx.db.patch(args.userId, { status: args.status });
	},
});

export const listCuratorApplications = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, "admin");
		const applications = await ctx.db
			.query("curatorApplications")
			.withIndex("by_status", (q) => q.eq("status", "pending"))
			.collect();
		return await Promise.all(
			applications.map(async (app) => {
				const applicant = await ctx.db.get(app.userId);
				return {
					id: app._id,
					pitch: app.pitch,
					submittedAt: app._creationTime,
					applicant: publicUser(applicant),
					applicantEmail: applicant?.email ?? "",
				};
			}),
		);
	},
});

export const reviewCuratorApplication = mutation({
	args: {
		applicationId: v.id("curatorApplications"),
		approve: v.boolean(),
		note: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const admin = await requireRole(ctx, "admin");
		const application = await ctx.db.get(args.applicationId);
		if (!application) throw new ConvexError("Application not found.");
		if (application.status !== "pending") {
			throw new ConvexError("This application has already been reviewed.");
		}
		await ctx.db.patch(application._id, {
			status: args.approve ? "approved" : "rejected",
			reviewedBy: admin._id,
			reviewNote: args.note,
		});
		if (args.approve) {
			const applicant = await ctx.db.get(application.userId);
			// Never downgrade an admin who happened to apply.
			if (applicant && roleOf(applicant) === "user") {
				await ctx.db.patch(application.userId, { role: "curator" });
			}
		}
	},
});

/** All events across the platform, for moderation. */
export const listEvents = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, "admin");
		const events = await ctx.db.query("events").collect();
		events.sort((a, b) => b.startsAt - a.startsAt);
		return await Promise.all(
			events.map(async (event) => {
				const curator = await ctx.db.get(event.curatorId);
				return {
					id: event._id,
					title: event.title,
					category: event.category,
					status: event.status,
					startsAt: event.startsAt,
					attendeeCount: event.attendeeCount,
					capacity: event.capacity,
					curatorName: curator?.name ?? "(unknown)",
				};
			}),
		);
	},
});
