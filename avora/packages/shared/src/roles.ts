/**
 * Avora role model.
 *
 * - `user`    — regular member: browses events, RSVPs, attends.
 * - `curator` — event host: everything a user can do, plus create and run events.
 * - `admin`   — platform leader: manages curators, users, and all events.
 *
 * Roles are strictly ordered; a higher role can do everything a lower role can.
 */
export const ROLES = ["user", "curator", "admin"] as const;
export type Role = (typeof ROLES)[number];

const ROLE_RANK: Record<Role, number> = { user: 0, curator: 1, admin: 2 };

export function roleAtLeast(role: Role, required: Role): boolean {
	return ROLE_RANK[role] >= ROLE_RANK[required];
}

export const ROLE_LABELS: Record<Role, string> = {
	user: "Member",
	curator: "Curator",
	admin: "Admin",
};

export const ACCOUNT_STATUSES = ["active", "suspended"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
