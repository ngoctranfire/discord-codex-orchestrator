import { palette } from "@avora/shared";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import { Stack } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { Platform } from "react-native";

const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL ?? "";
if (!convexUrl) {
	console.warn("EXPO_PUBLIC_CONVEX_URL is not set — copy .env.example to .env");
}
// Fall back to a syntactically valid placeholder so the app still boots
// (with a console warning) when the env var is missing.
const convex = new ConvexReactClient(
	convexUrl || "https://placeholder.convex.cloud",
	{ unsavedChangesWarning: false },
);

const secureStorage = {
	getItem: SecureStore.getItemAsync,
	setItem: SecureStore.setItemAsync,
	removeItem: SecureStore.deleteItemAsync,
};

export default function RootLayout() {
	return (
		<ConvexAuthProvider
			client={convex}
			storage={Platform.OS === "web" ? undefined : secureStorage}
		>
			<StatusBar style="light" />
			<Stack
				screenOptions={{
					headerShown: false,
					contentStyle: { backgroundColor: palette.bg },
				}}
			/>
		</ConvexAuthProvider>
	);
}
