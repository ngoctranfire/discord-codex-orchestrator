import { curatorApplicationInputSchema, profileInputSchema } from "@avora/shared";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { currentUser, publicUser, requireUser, roleOf } from "./lib/access";

/** The signed-in user's own profile (null when signed out). */
export const me = query({
	args: {},
	handler: async (ctx) => {
		const user = await currentUser(ctx);
		if (!user) return null;
		return {
			id: user._id,
			name: user.name ?? "",
			email: user.email ?? "",
			image: user.image,
			bio: user.bio ?? "",
			role: roleOf(user),
			status: user.status ?? "active",
		};
	},
});

export const updateProfile = mutation({
	args: { name: v.string(), bio: v.optional(v.string()) },
	handler: async (ctx, args) => {
		const user = await requireUser(ctx);
		const parsed = profileInputSchema.safeParse(args);
		if (!parsed.success) {
			throw new ConvexError(parsed.error.issues[0]?.message ?? "Invalid profile");
		}
		await ctx.db.patch(user._id, {
			name: parsed.data.name,
			bio: parsed.data.bio,
		});
	},
});

/** Apply to become a curator. Admins review applications in the admin portal. */
export const applyForCurator = mutation({
	args: { pitch: v.string() },
	handler: async (ctx, args) => {
		const user = await requireUser(ctx);
		if (roleOf(user) !== "user") {
			throw new ConvexError("You already have curator access.");
		}
		const parsed = curatorApplicationInputSchema.safeParse(args);
		if (!parsed.success) {
			throw new ConvexError(parsed.error.issues[0]?.message ?? "Invalid application");
		}
		const existing = await ctx.db
			.query("curatorApplications")
			.withIndex("by_user", (q) => q.eq("userId", user._id))
			.collect();
		if (existing.some((a) => a.status === "pending")) {
			throw new ConvexError("You already have a pending application.");
		}
		await ctx.db.insert("curatorApplications", {
			userId: user._id,
			pitch: parsed.data.pitch,
			status: "pending",
		});
	},
});

/** The signed-in user's most recent curator application, if any. */
export const myCuratorApplication = query({
	args: {},
	handler: async (ctx) => {
		const user = await currentUser(ctx);
		if (!user) return null;
		const applications = await ctx.db
			.query("curatorApplications")
			.withIndex("by_user", (q) => q.eq("userId", user._id))
			.collect();
		const latest = applications.sort((a, b) => b._creationTime - a._creationTime)[0];
		if (!latest) return null;
		return {
			id: latest._id,
			status: latest.status,
			pitch: latest.pitch,
			reviewNote: latest.reviewNote,
			submittedAt: latest._creationTime,
		};
	},
});

/** Public curator profile for event pages. */
export const curatorProfile = query({
	args: { userId: v.id("users") },
	handler: async (ctx, args) => {
		const user = await ctx.db.get(args.userId);
		return publicUser(user);
	},
});
