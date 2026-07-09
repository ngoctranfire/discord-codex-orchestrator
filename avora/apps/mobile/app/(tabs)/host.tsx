import { api } from "@avora/backend/convex/_generated/api";
import type { EventStatus } from "@avora/shared";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { EventCard } from "@/components/EventCard";
import {
	Badge,
	Button,
	EmptyState,
	Loading,
	Screen,
	SectionHeading,
	Subtitle,
	Title,
} from "@/components/ui";
import { View } from "react-native";
import { spacing } from "@avora/shared";

const STATUS_TONE: Record<EventStatus, "neutral" | "accent" | "success" | "warning" | "danger"> = {
	draft: "warning",
	published: "success",
	cancelled: "danger",
	completed: "neutral",
};

export default function Host() {
	const router = useRouter();
	const mine = useQuery(api.events.listMine, {});

	return (
		<Screen>
			<Title>Host</Title>
			<Subtitle>Your events, from draft to door.</Subtitle>
			<Button label="Create an event" onPress={() => router.push("/host/new")} />
			{mine === undefined ? (
				<Loading />
			) : mine.length === 0 ? (
				<EmptyState
					title="You haven't hosted yet"
					body="Create your first event — drafts stay private until you publish."
				/>
			) : (
				<>
					<SectionHeading>Your events</SectionHeading>
					{mine.map((event) => (
						<View key={event.id} style={{ gap: spacing.xs }}>
							<Badge label={event.status} tone={STATUS_TONE[event.status]} />
							<EventCard
								title={event.title}
								category={event.category}
								startsAt={event.startsAt}
								locationName={event.locationName}
								priceCents={event.priceCents}
								spotsLeft={event.spotsLeft}
								onPress={() => router.push(`/host/${event.id}`)}
							/>
						</View>
					))}
				</>
			)}
		</Screen>
	);
}
