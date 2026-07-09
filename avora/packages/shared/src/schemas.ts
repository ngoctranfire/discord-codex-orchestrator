import { z } from "zod";
import { EVENT_CATEGORIES } from "./events";

/** Zod schemas for user-supplied input, shared by client-side forms and server-side validation. */

export const eventInputSchema = z.object({
	title: z.string().trim().min(3, "Title must be at least 3 characters").max(80),
	description: z.string().trim().min(10, "Tell people what to expect").max(2000),
	category: z.enum(EVENT_CATEGORIES),
	locationName: z.string().trim().min(2).max(120),
	locationAddress: z.string().trim().max(240).optional().default(""),
	startsAt: z.number().int().positive(),
	endsAt: z.number().int().positive(),
	capacity: z.number().int().min(1).max(10000),
	priceCents: z.number().int().min(0).max(1_000_000),
	coverImageUrl: z.string().url().optional(),
}).refine((e) => e.endsAt > e.startsAt, {
	message: "End time must be after start time",
	path: ["endsAt"],
});
export type EventInput = z.infer<typeof eventInputSchema>;

export const profileInputSchema = z.object({
	name: z.string().trim().min(1, "Name is required").max(60),
	bio: z.string().trim().max(280).optional().default(""),
});
export type ProfileInput = z.infer<typeof profileInputSchema>;

export const curatorApplicationInputSchema = z.object({
	pitch: z
		.string()
		.trim()
		.min(30, "Tell us a bit more about what you want to host (30+ chars)")
		.max(1000),
});
export type CuratorApplicationInput = z.infer<
	typeof curatorApplicationInputSchema
>;
