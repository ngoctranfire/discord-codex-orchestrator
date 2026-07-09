/**
 * Avora design tokens.
 *
 * NOTE: These are placeholder tokens standing in for the Avora.dc.html design
 * file (the claude.ai/design project could not be fetched from this
 * environment). Every screen in the mobile app and admin portal styles itself
 * exclusively from these tokens, so swapping in the real design is a
 * single-file change.
 */
export const palette = {
	// Backgrounds — deep ink with a subtle violet cast ("aurora at night").
	bg: "#0B0C12",
	surface: "#151726",
	surfaceRaised: "#1D2033",
	border: "#2A2E45",

	// Aurora accent ramp.
	accent: "#8B7CF6",
	accentSoft: "#2C2A4A",
	accentAlt: "#4FD1C5",

	// Text.
	textPrimary: "#F4F3FF",
	textSecondary: "#A6A8C4",
	textMuted: "#6E7191",
	textOnAccent: "#0B0C12",

	// Semantic.
	success: "#4ADE80",
	warning: "#FBBF24",
	danger: "#F87171",
} as const;

export const spacing = {
	xs: 4,
	sm: 8,
	md: 16,
	lg: 24,
	xl: 32,
	xxl: 48,
} as const;

export const radius = {
	sm: 8,
	md: 14,
	lg: 22,
	pill: 999,
} as const;

export const typography = {
	display: { fontSize: 32, fontWeight: "700" as const, letterSpacing: -0.5 },
	title: { fontSize: 22, fontWeight: "700" as const, letterSpacing: -0.3 },
	heading: { fontSize: 17, fontWeight: "600" as const },
	body: { fontSize: 15, fontWeight: "400" as const },
	caption: { fontSize: 13, fontWeight: "400" as const },
	label: { fontSize: 12, fontWeight: "600" as const, letterSpacing: 0.6 },
} as const;

export const theme = { palette, spacing, radius, typography } as const;
export type Theme = typeof theme;
