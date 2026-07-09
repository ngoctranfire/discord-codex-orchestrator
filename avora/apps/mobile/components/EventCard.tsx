import {
	EVENT_CATEGORY_LABELS,
	type EventCategory,
	formatEventTime,
	formatPrice,
	palette,
	radius,
	spacing,
	typography,
} from "@avora/shared";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

export const CATEGORY_ICONS: Record<EventCategory, keyof typeof Ionicons.glyphMap> = {
	dining: "restaurant",
	nightlife: "moon",
	arts: "color-palette",
	wellness: "leaf",
	outdoors: "trail-sign",
	music: "musical-notes",
	community: "people",
	workshop: "construct",
};

export function EventCard({
	title,
	category,
	startsAt,
	locationName,
	priceCents,
	spotsLeft,
	curatorName,
	onPress,
}: {
	title: string;
	category: EventCategory;
	startsAt: number;
	locationName: string;
	priceCents: number;
	spotsLeft?: number;
	curatorName?: string;
	onPress: () => void;
}) {
	return (
		<Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}>
			<View style={styles.iconWell}>
				<Ionicons name={CATEGORY_ICONS[category]} size={22} color={palette.accent} />
			</View>
			<View style={styles.body}>
				<Text style={styles.category}>{EVENT_CATEGORY_LABELS[category]}</Text>
				<Text style={styles.title} numberOfLines={2}>
					{title}
				</Text>
				<Text style={styles.meta}>
					{formatEventTime(startsAt)} · {locationName}
				</Text>
				{curatorName ? <Text style={styles.meta}>Hosted by {curatorName}</Text> : null}
				<View style={styles.footer}>
					<Text style={styles.price}>{formatPrice(priceCents)}</Text>
					{spotsLeft !== undefined ? (
						<Text style={[styles.meta, spotsLeft === 0 && { color: palette.warning }]}>
							{spotsLeft === 0 ? "Waitlist only" : `${spotsLeft} spots left`}
						</Text>
					) : null}
				</View>
			</View>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	card: {
		flexDirection: "row",
		gap: spacing.md,
		backgroundColor: palette.surface,
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: palette.border,
		padding: spacing.md,
	},
	iconWell: {
		width: 48,
		height: 48,
		borderRadius: radius.md,
		backgroundColor: palette.accentSoft,
		alignItems: "center",
		justifyContent: "center",
	},
	body: { flex: 1, gap: 4 },
	category: { ...typography.label, color: palette.accent, textTransform: "uppercase" },
	title: { ...typography.heading, color: palette.textPrimary },
	meta: { ...typography.caption, color: palette.textSecondary },
	footer: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		marginTop: 4,
	},
	price: { ...typography.heading, color: palette.accentAlt },
});
