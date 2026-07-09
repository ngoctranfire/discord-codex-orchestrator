/** Event domain constants shared by the mobile app, admin portal, and Convex backend. */

export const EVENT_CATEGORIES = [
	"dining",
	"nightlife",
	"arts",
	"wellness",
	"outdoors",
	"music",
	"community",
	"workshop",
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
	dining: "Dining",
	nightlife: "Nightlife",
	arts: "Arts & Culture",
	wellness: "Wellness",
	outdoors: "Outdoors",
	music: "Music",
	community: "Community",
	workshop: "Workshops",
};

export const EVENT_STATUSES = [
	"draft",
	"published",
	"cancelled",
	"completed",
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const RSVP_STATUSES = [
	"going",
	"waitlisted",
	"cancelled",
	"checked_in",
] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

export const CURATOR_APPLICATION_STATUSES = [
	"pending",
	"approved",
	"rejected",
] as const;
export type CuratorApplicationStatus =
	(typeof CURATOR_APPLICATION_STATUSES)[number];

/** Price in cents; 0 means free. */
export function formatPrice(priceCents: number): string {
	if (priceCents === 0) return "Free";
	return `$${(priceCents / 100).toFixed(priceCents % 100 === 0 ? 0 : 2)}`;
}

export function formatEventTime(startsAt: number): string {
	return new Date(startsAt).toLocaleString(undefined, {
		weekday: "short",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});
}
