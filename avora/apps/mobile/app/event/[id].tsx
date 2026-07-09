import { api } from "@avora/backend/convex/_generated/api";
import type { Id } from "@avora/backend/convex/_generated/dataModel";
import {
	EVENT_CATEGORY_LABELS,
	formatEventTime,
	formatPrice,
	palette,
	roleAtLeast,
	spacing,
	typography,
} from "@avora/shared";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery } from "convex/react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CATEGORY_ICONS } from "@/components/EventCard";
import {
	Badge,
	Button,
	Card,
	EmptyState,
	ErrorText,
	Loading,
	Screen,
	Subtitle,
} from "@/components/ui";

export default function EventDetail() {
	const router = useRouter();
	const { id } = useLocalSearchParams<{ id: string }>();
	const eventId = id as Id<"events">;
	const event = useQuery(api.events.get, { eventId });
	const me = useQuery(api.users.me, {});
	const join = useMutation(api.rsvps.join);
	const leave = useMutation(api.rsvps.leave);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	if (event === undefined) {
		return (
			<Screen scroll={false}>
				<Loading />
			</Screen>
		);
	}
	if (event === null) {
		return (
			<Screen scroll={false}>
				<EmptyState title="Event not found" body="It may have been removed." />
				<Button label="Back" variant="secondary" onPress={() => router.back()} />
			</Screen>
		);
	}

	const canManage =
		me != null &&
		(me.id === event.curator?.id || roleAtLeast(me.role, "admin"));

	const act = async (fn: () => Promise<unknown>) => {
		setError("");
		setBusy(true);
		try {
			await fn();
		} catch (e) {
			setError(e instanceof Error ? e.message : "Something went wrong.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<Button label="← Back" variant="ghost" onPress={() => router.back()} style={styles.back} />
			<View style={styles.hero}>
				<Ionicons name={CATEGORY_ICONS[event.category]} size={36} color={palette.accent} />
				<Text style={styles.category}>{EVENT_CATEGORY_LABELS[event.category]}</Text>
			</View>
			<Text style={styles.title}>{event.title}</Text>
			{event.status !== "published" && <Badge label={event.status} tone="warning" />}

			<Card>
				<Row icon="time" text={formatEventTime(event.startsAt)} />
				<Row
					icon="location"
					text={
						event.locationAddress
							? `${event.locationName} · ${event.locationAddress}`
							: event.locationName
					}
				/>
				<Row icon="pricetag" text={formatPrice(event.priceCents)} />
				<Row
					icon="people"
					text={
						event.spotsLeft > 0
							? `${event.spotsLeft} of ${event.capacity} spots left`
							: "Full — waitlist open"
					}
				/>
				{event.curator && <Row icon="sparkles" text={`Hosted by ${event.curator.name}`} />}
			</Card>

			<Subtitle>{event.description}</Subtitle>
			<ErrorText>{error}</ErrorText>

			{event.myRsvpStatus === null ? (
				<Button
					label={event.spotsLeft > 0 ? "Reserve a spot" : "Join the waitlist"}
					onPress={() => act(() => join({ eventId }))}
					loading={busy}
					disabled={event.status !== "published"}
				/>
			) : (
				<>
					<Badge
						label={
							event.myRsvpStatus === "going"
								? "You're going"
								: event.myRsvpStatus === "waitlisted"
									? "You're waitlisted"
									: "Checked in"
						}
						tone={event.myRsvpStatus === "waitlisted" ? "warning" : "success"}
					/>
					{event.myRsvpStatus !== "checked_in" && (
						<Button
							label="Cancel my spot"
							variant="secondary"
							onPress={() => act(() => leave({ eventId }))}
							loading={busy}
						/>
					)}
				</>
			)}

			{canManage && (
				<Button
					label="Manage this event"
					variant="secondary"
					onPress={() => router.push(`/host/${event.id}`)}
				/>
			)}
		</Screen>
	);
}

function Row({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
	return (
		<View style={styles.row}>
			<Ionicons name={icon} size={16} color={palette.textMuted} />
			<Text style={styles.rowText}>{text}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	back: { alignSelf: "flex-start", paddingHorizontal: 0, paddingVertical: 0 },
	hero: {
		height: 140,
		borderRadius: 22,
		backgroundColor: palette.accentSoft,
		alignItems: "center",
		justifyContent: "center",
		gap: spacing.sm,
	},
	category: { ...typography.label, color: palette.accent, textTransform: "uppercase" },
	title: { ...typography.display, color: palette.textPrimary },
	row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
	rowText: { ...typography.body, color: palette.textSecondary, flex: 1 },
});
