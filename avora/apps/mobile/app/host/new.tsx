import { api } from "@avora/backend/convex/_generated/api";
import {
	EVENT_CATEGORIES,
	EVENT_CATEGORY_LABELS,
	type EventCategory,
	eventInputSchema,
	spacing,
} from "@avora/shared";
import { useMutation } from "convex/react";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import {
	Button,
	Chip,
	ErrorText,
	Input,
	Screen,
	SectionHeading,
	Subtitle,
	Title,
} from "@/components/ui";

/** Parse "YYYY-MM-DD HH:MM" in the device's local timezone. */
function parseLocalDateTime(value: string): number | null {
	const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/);
	if (!match) return null;
	const [, y, mo, d, h, mi] = match;
	const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
	return Number.isNaN(date.getTime()) ? null : date.getTime();
}

export default function NewEvent() {
	const router = useRouter();
	const create = useMutation(api.events.create);

	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [category, setCategory] = useState<EventCategory>("community");
	const [locationName, setLocationName] = useState("");
	const [locationAddress, setLocationAddress] = useState("");
	const [startsAt, setStartsAt] = useState("");
	const [duration, setDuration] = useState("2");
	const [capacity, setCapacity] = useState("20");
	const [price, setPrice] = useState("0");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	const submit = async () => {
		setError("");
		const start = parseLocalDateTime(startsAt);
		if (start === null) {
			setError("Start time must look like 2026-08-01 19:00");
			return;
		}
		const hours = Number(duration);
		if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
			setError("Duration must be a number of hours between 0 and 24.");
			return;
		}
		const input = {
			title,
			description,
			category,
			locationName,
			locationAddress,
			startsAt: start,
			endsAt: start + Math.round(hours * 60) * 60 * 1000,
			capacity: Math.round(Number(capacity)),
			priceCents: Math.round(Number(price) * 100),
		};
		const parsed = eventInputSchema.safeParse(input);
		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Check the form and try again.");
			return;
		}
		setBusy(true);
		try {
			const eventId = await create(input);
			router.replace(`/host/${eventId}`);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Could not create the event.");
			setBusy(false);
		}
	};

	return (
		<Screen>
			<Button label="← Back" variant="ghost" onPress={() => router.back()} style={{ alignSelf: "flex-start", paddingHorizontal: 0, paddingVertical: 0 }} />
			<Title>New event</Title>
			<Subtitle>It stays a private draft until you publish it.</Subtitle>

			<Input label="Title" value={title} onChangeText={setTitle} placeholder="Candlelit supper club" />
			<Input
				label="Description"
				value={description}
				onChangeText={setDescription}
				placeholder="What should guests expect?"
				multiline
			/>

			<SectionHeading>Category</SectionHeading>
			<ScrollView horizontal showsHorizontalScrollIndicator={false}>
				<View style={{ flexDirection: "row", gap: spacing.sm }}>
					{EVENT_CATEGORIES.map((c) => (
						<Chip
							key={c}
							label={EVENT_CATEGORY_LABELS[c]}
							selected={category === c}
							onPress={() => setCategory(c)}
						/>
					))}
				</View>
			</ScrollView>

			<Input label="Venue" value={locationName} onChangeText={setLocationName} placeholder="The Archive Room" />
			<Input label="Address (optional)" value={locationAddress} onChangeText={setLocationAddress} placeholder="112 Mercer St" />
			<Input
				label="Starts (YYYY-MM-DD HH:MM)"
				value={startsAt}
				onChangeText={setStartsAt}
				placeholder="2026-08-01 19:00"
				autoCapitalize="none"
			/>
			<Input label="Duration (hours)" value={duration} onChangeText={setDuration} keyboardType="decimal-pad" />
			<Input label="Capacity" value={capacity} onChangeText={setCapacity} keyboardType="number-pad" />
			<Input label="Price (USD, 0 = free)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />

			<ErrorText>{error}</ErrorText>
			<Button label="Save draft" onPress={submit} loading={busy} />
		</Screen>
	);
}
