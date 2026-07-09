import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";

/**
 * Bootstrap the first admin (run from the CLI after they sign up in the app):
 *   npx convex run seed:promoteAdmin '{"email": "you@example.com"}'
 */
export const promoteAdmin = internalMutation({
	args: { email: v.string() },
	handler: async (ctx, args) => {
		const user = await ctx.db
			.query("users")
			.withIndex("email", (q) => q.eq("email", args.email))
			.unique();
		if (!user) throw new ConvexError(`No user with email ${args.email}`);
		await ctx.db.patch(user._id, { role: "admin", status: "active" });
		return `${args.email} is now an admin`;
	},
});

/** Demo data for local development:  bun run seed  (convex run seed:run) */
export const run = internalMutation({
	args: {},
	handler: async (ctx) => {
		const existing = await ctx.db.query("events").first();
		if (existing) return "Already seeded — skipping.";

		const curatorId = await ctx.db.insert("users", {
			name: "Maya Chen",
			email: "maya@avora.demo",
			bio: "Supper clubs and late-night listening sessions.",
			role: "curator",
			status: "active",
		});

		const day = 24 * 60 * 60 * 1000;
		const base = Date.now() + 2 * day;
		const seedEvents = [
			{
				title: "Candlelit Supper Club",
				description:
					"An intimate five-course tasting menu with natural wine pairings, hosted around one long table. Come alone or bring a friend — seats are assigned to spark new conversations.",
				category: "dining" as const,
				locationName: "The Archive Room",
				locationAddress: "112 Mercer St",
				startsAt: base,
				endsAt: base + 3 * 60 * 60 * 1000,
				capacity: 18,
				priceCents: 8500,
			},
			{
				title: "Vinyl Listening Session: Alice Coltrane",
				description:
					"A deep listen through Journey in Satchidananda on an audiophile system, followed by an open discussion. Tea and incense provided.",
				category: "music" as const,
				locationName: "Low End Theory Loft",
				locationAddress: "48 Bogart St",
				startsAt: base + 3 * day,
				endsAt: base + 3 * day + 2 * 60 * 60 * 1000,
				capacity: 25,
				priceCents: 0,
			},
			{
				title: "Sunrise Trail Run + Cold Plunge",
				description:
					"Five easy miles along the ridge, then a guided cold plunge and hot coffee. All paces welcome — nobody runs alone.",
				category: "outdoors" as const,
				locationName: "North Gate Trailhead",
				locationAddress: "Skyline Blvd",
				startsAt: base + 5 * day,
				endsAt: base + 5 * day + 2.5 * 60 * 60 * 1000,
				capacity: 30,
				priceCents: 1500,
			},
		];

		for (const event of seedEvents) {
			await ctx.db.insert("events", {
				...event,
				curatorId,
				status: "published",
				attendeeCount: 0,
			});
		}
		return `Seeded ${seedEvents.length} events hosted by Maya Chen.`;
	},
});
