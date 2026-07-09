import { palette, spacing, typography } from "@avora/shared";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth } from "convex/react";
import { Redirect } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, ErrorText, Input, Screen } from "@/components/ui";

export default function SignIn() {
	const { isAuthenticated } = useConvexAuth();
	const { signIn } = useAuthActions();
	const [flow, setFlow] = useState<"signIn" | "signUp">("signIn");
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	if (isAuthenticated) return <Redirect href="/(tabs)/explore" />;

	const submit = async () => {
		setError("");
		if (!email.trim() || password.length < 8) {
			setError("Enter your email and a password of at least 8 characters.");
			return;
		}
		if (flow === "signUp" && !name.trim()) {
			setError("Enter your name.");
			return;
		}
		setBusy(true);
		try {
			await signIn("password", { email: email.trim(), password, name: name.trim(), flow });
		} catch {
			setError(
				flow === "signIn"
					? "Could not sign in. Check your email and password."
					: "Could not create the account. Try a different email.",
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<View style={styles.hero}>
				<Text style={styles.wordmark}>Avora</Text>
				<Text style={styles.tagline}>Curated experiences, real people.</Text>
			</View>
			{flow === "signUp" && (
				<Input label="Name" value={name} onChangeText={setName} placeholder="Your name" />
			)}
			<Input
				label="Email"
				value={email}
				onChangeText={setEmail}
				placeholder="you@example.com"
				autoCapitalize="none"
				keyboardType="email-address"
			/>
			<Input
				label="Password"
				value={password}
				onChangeText={setPassword}
				placeholder="At least 8 characters"
				secureTextEntry
			/>
			<ErrorText>{error}</ErrorText>
			<Button
				label={flow === "signIn" ? "Sign in" : "Create account"}
				onPress={submit}
				loading={busy}
			/>
			<Button
				label={
					flow === "signIn" ? "New here? Create an account" : "Already a member? Sign in"
				}
				variant="ghost"
				onPress={() => setFlow(flow === "signIn" ? "signUp" : "signIn")}
			/>
		</Screen>
	);
}

const styles = StyleSheet.create({
	hero: { paddingVertical: spacing.xxl, gap: spacing.sm, alignItems: "center" },
	wordmark: { ...typography.display, fontSize: 44, color: palette.textPrimary },
	tagline: { ...typography.body, color: palette.textSecondary },
});
