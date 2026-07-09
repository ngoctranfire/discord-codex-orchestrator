import { api } from "@avora/backend/convex/_generated/api";
import {
	EVENT_CATEGORIES,
	EVENT_CATEGORY_LABELS,
	type EventCategory,
	spacing,
} from "@avora/shared";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { EventCard } from "@/components/EventCard";
import { Chip, EmptyState, Loading, Screen, Subtitle, Title } from "@/components/ui";

export default function Explore() {
	const router = useRouter();
	const [category, setCategory] = useState<EventCategory | null>(null);
	const events = useQuery(api.events.listPublished, {
		category: category ?? undefined,
	});

	return (
		<Screen>
			<Title>Explore</Title>
			<Subtitle>Small-group experiences picked by our curators.</Subtitle>
			<ScrollView horizontal showsHorizontalScrollIndicator={false}>
				<View style={{ flexDirection: "row", gap: spacing.sm }}>
					<Chip label="All" selected={category === null} onPress={() => setCategory(null)} />
					{EVENT_CATEGORIES.map((c) => (
						<Chip
							key={c}
							label={EVENT_CATEGORY_LABELS[c]}
							selected={category === c}
							onPress={() => setCategory(category === c ? null : c)}
						/>
					))}
				</View>
			</ScrollView>
			{events === undefined ? (
				<Loading />
			) : events.length === 0 ? (
				<EmptyState
					title="Nothing scheduled yet"
					body="Check back soon — curators are always cooking up something new."
				/>
			) : (
				events.map((event) => (
					<EventCard
						key={event.id}
						title={event.title}
						category={event.category}
						startsAt={event.startsAt}
						locationName={event.locationName}
						priceCents={event.priceCents}
						spotsLeft={event.spotsLeft}
						curatorName={event.curator?.name}
						onPress={() => router.push(`/event/${event.id}`)}
					/>
				))
			)}
		</Screen>
	);
}
