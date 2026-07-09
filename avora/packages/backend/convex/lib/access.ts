import { type Role, roleAtLeast } from "@avora/shared";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

export async function currentUser(ctx: Ctx): Promise<Doc<"users"> | null> {
	const userId = await getAuthUserId(ctx);
	if (userId === null) return null;
	return await ctx.db.get(userId);
}

export function roleOf(user: Doc<"users">): Role {
	return user.role ?? "user";
}

export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
	const user = await currentUser(ctx);
	if (!user) throw new ConvexError("You must be signed in.");
	if ((user.status ?? "active") === "suspended") {
		throw new ConvexError("This account is suspended.");
	}
	return user;
}

export async function requireRole(ctx: Ctx, required: Role): Promise<Doc<"users">> {
	const user = await requireUser(ctx);
	if (!roleAtLeast(roleOf(user), required)) {
		throw new ConvexError(`This action requires ${required} access.`);
	}
	return user;
}

/** Curators can manage their own events; admins can manage any event. */
export async function requireEventManager(
	ctx: Ctx,
	event: Doc<"events">,
): Promise<Doc<"users">> {
	const user = await requireRole(ctx, "curator");
	if (event.curatorId !== user._id && !roleAtLeast(roleOf(user), "admin")) {
		throw new ConvexError("You can only manage your own events.");
	}
	return user;
}

export function publicUser(user: Doc<"users"> | null) {
	if (!user) return null;
	return {
		id: user._id,
		name: user.name ?? "Avora member",
		image: user.image,
		role: roleOf(user),
		bio: user.bio ?? "",
	};
}
