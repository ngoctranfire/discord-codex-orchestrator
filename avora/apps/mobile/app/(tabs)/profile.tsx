import { api } from "@avora/backend/convex/_generated/api";
import { ROLE_LABELS } from "@avora/shared";
import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import {
	Badge,
	Button,
	Card,
	ErrorText,
	Input,
	Loading,
	Screen,
	SectionHeading,
	Subtitle,
	Title,
} from "@/components/ui";

export default function Profile() {
	const { signOut } = useAuthActions();
	const me = useQuery(api.users.me, {});
	const application = useQuery(api.users.myCuratorApplication, {});
	const updateProfile = useMutation(api.users.updateProfile);
	const applyForCurator = useMutation(api.users.applyForCurator);

	const [name, setName] = useState("");
	const [bio, setBio] = useState("");
	const [pitch, setPitch] = useState("");
	const [message, setMessage] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (me) {
			setName(me.name);
			setBio(me.bio);
		}
	}, [me]);

	if (me === undefined || application === undefined) {
		return (
			<Screen scroll={false}>
				<Loading />
			</Screen>
		);
	}
	if (me === null) return null;

	const saveProfile = async () => {
		setError("");
		setMessage("");
		setBusy(true);
		try {
			await updateProfile({ name, bio });
			setMessage("Profile saved.");
		} catch (e) {
			setError(e instanceof Error ? e.message : "Could not save profile.");
		} finally {
			setBusy(false);
		}
	};

	const submitApplication = async () => {
		setError("");
		setMessage("");
		setBusy(true);
		try {
			await applyForCurator({ pitch });
			setPitch("");
			setMessage("Application submitted — an admin will review it soon.");
		} catch (e) {
			setError(e instanceof Error ? e.message : "Could not submit the application.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<Title>Profile</Title>
			<Badge label={ROLE_LABELS[me.role]} tone={me.role === "user" ? "neutral" : "accent"} />
			<Subtitle>{me.email}</Subtitle>

			<SectionHeading>About you</SectionHeading>
			<Input label="Name" value={name} onChangeText={setName} placeholder="Your name" />
			<Input
				label="Bio"
				value={bio}
				onChangeText={setBio}
				placeholder="A line about you"
				multiline
			/>
			<ErrorText>{error}</ErrorText>
			{message ? <Subtitle>{message}</Subtitle> : null}
			<Button label="Save profile" onPress={saveProfile} loading={busy} />

			{me.role === "user" && (
				<>
					<SectionHeading>Become a curator</SectionHeading>
					{application?.status === "pending" ? (
						<Card>
							<Badge label="Application pending" tone="warning" />
							<Subtitle>We&apos;ll notify you once an admin reviews it.</Subtitle>
						</Card>
					) : (
						<Card>
							{application?.status === "rejected" && (
								<Badge label="Previous application declined" tone="danger" />
							)}
							<Subtitle>
								Curators host Avora experiences. Tell us what you&apos;d bring.
							</Subtitle>
							<Input
								value={pitch}
								onChangeText={setPitch}
								placeholder="What would you host, and why you?"
								multiline
							/>
							<Button label="Apply" variant="secondary" onPress={submitApplication} loading={busy} />
						</Card>
					)}
				</>
			)}

			<SectionHeading>Account</SectionHeading>
			<Button label="Sign out" variant="danger" onPress={() => void signOut()} />
		</Screen>
	);
}
