import { api } from "@avora/backend/convex/_generated/api";
import type { Id } from "@avora/backend/convex/_generated/dataModel";
import { formatEventTime, palette, spacing, typography } from "@avora/shared";
import { useMutation, useQuery } from "convex/react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
	Badge,
	Button,
	Card,
	EmptyState,
	ErrorText,
	Loading,
	Screen,
	SectionHeading,
	Subtitle,
	Title,
} from "@/components/ui";

/** Curator console for one event: publish, cancel, and door check-in. */
export default function ManageEvent() {
	const router = useRouter();
	const { id } = useLocalSearchParams<{ id: string }>();
	const eventId = id as Id<"events">;
	const event = useQuery(api.events.get, { eventId });
	// attendees throws for non-managers; the route is only linked for managers.
	const attendees = useQuery(api.events.attendees, { eventId });
	const publish = useMutation(api.events.publish);
	const cancel = useMutation(api.events.cancel);
	const checkIn = useMutation(api.rsvps.checkIn);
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
			</Screen>
		);
	}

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
			<Button
				label="← Back"
				variant="ghost"
				onPress={() => router.back()}
				style={{ alignSelf: "flex-start", paddingHorizontal: 0, paddingVertical: 0 }}
			/>
			<Title>{event.title}</Title>
			<View style={styles.statusRow}>
				<Badge
					label={event.status}
					tone={
						event.status === "published"
							? "success"
							: event.status === "draft"
								? "warning"
								: "danger"
					}
				/>
				<Subtitle>{formatEventTime(event.startsAt)}</Subtitle>
			</View>
			<Subtitle>
				{event.attendeeCount} going · {event.capacity} capacity
			</Subtitle>
			<ErrorText>{error}</ErrorText>

			{event.status === "draft" && (
				<Button label="Publish event" onPress={() => act(() => publish({ eventId }))} loading={busy} />
			)}
			{(event.status === "draft" || event.status === "published") && (
				<Button
					label="Cancel event"
					variant="danger"
					onPress={() => act(() => cancel({ eventId }))}
					loading={busy}
				/>
			)}

			<SectionHeading>Guest list</SectionHeading>
			{attendees === undefined ? (
				<Loading />
			) : attendees.length === 0 ? (
				<EmptyState title="No RSVPs yet" body="Publish the event and share it to fill the room." />
			) : (
				attendees.map((a) => (
					<Card key={a.rsvpId} style={styles.guestCard}>
						<View style={{ flex: 1, gap: 2 }}>
							<Text style={styles.guestName}>{a.user?.name ?? "Member"}</Text>
							<Badge
								label={
									a.status === "checked_in"
										? "Checked in"
										: a.status === "waitlisted"
											? "Waitlisted"
											: "Going"
								}
								tone={
									a.status === "checked_in"
										? "success"
										: a.status === "waitlisted"
											? "warning"
											: "accent"
								}
							/>
						</View>
						{a.status === "going" && (
							<Button
								label="Check in"
								variant="secondary"
								onPress={() => act(() => checkIn({ rsvpId: a.rsvpId }))}
							/>
						)}
					</Card>
				))
			)}
		</Screen>
	);
}

const styles = StyleSheet.create({
	statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
	guestCard: { flexDirection: "row", alignItems: "center", gap: spacing.md },
	guestName: { ...typography.heading, color: palette.textPrimary },
});
