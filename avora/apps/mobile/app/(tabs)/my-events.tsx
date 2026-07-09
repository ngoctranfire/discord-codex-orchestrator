import { api } from "@avora/backend/convex/_generated/api";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { EventCard } from "@/components/EventCard";
import {
	Badge,
	EmptyState,
	Loading,
	Screen,
	SectionHeading,
	Title,
} from "@/components/ui";
import { View } from "react-native";
import { spacing } from "@avora/shared";

export default function MyEvents() {
	const router = useRouter();
	const mine = useQuery(api.rsvps.mine, {});

	if (mine === undefined) {
		return (
			<Screen scroll={false}>
				<Loading />
			</Screen>
		);
	}

	const now = Date.now();
	const upcoming = mine.filter((e) => e.endsAt >= now && e.eventStatus !== "cancelled");
	const past = mine.filter((e) => e.endsAt < now || e.eventStatus === "cancelled");

	return (
		<Screen>
			<Title>My Events</Title>
			{mine.length === 0 && (
				<EmptyState
					title="No plans yet"
					body="RSVP to something in Explore and it will show up here."
				/>
			)}
			{upcoming.length > 0 && <SectionHeading>Upcoming</SectionHeading>}
			{upcoming.map((event) => (
				<View key={event.id} style={{ gap: spacing.xs }}>
					{event.rsvpStatus === "waitlisted" && <Badge label="Waitlisted" tone="warning" />}
					{event.eventStatus === "cancelled" && <Badge label="Cancelled" tone="danger" />}
					<EventCard
						title={event.title}
						category={event.category}
						startsAt={event.startsAt}
						locationName={event.locationName}
						priceCents={event.priceCents}
						onPress={() => router.push(`/event/${event.id}`)}
					/>
				</View>
			))}
			{past.length > 0 && <SectionHeading>Past</SectionHeading>}
			{past.map((event) => (
				<EventCard
					key={event.id}
					title={event.title}
					category={event.category}
					startsAt={event.startsAt}
					locationName={event.locationName}
					priceCents={event.priceCents}
					onPress={() => router.push(`/event/${event.id}`)}
				/>
			))}
		</Screen>
	);
}
