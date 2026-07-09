import { api } from "@avora/backend/convex/_generated/api";
import { palette, roleAtLeast } from "@avora/shared";
import { Ionicons } from "@expo/vector-icons";
import { useConvexAuth, useQuery } from "convex/react";
import { Redirect, Tabs } from "expo-router";
import { Loading } from "@/components/ui";

export default function TabsLayout() {
	const { isLoading, isAuthenticated } = useConvexAuth();
	const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");

	if (isLoading || (isAuthenticated && me === undefined)) return <Loading />;
	if (!isAuthenticated) return <Redirect href="/sign-in" />;

	const isCurator = me ? roleAtLeast(me.role, "curator") : false;

	return (
		<Tabs
			screenOptions={{
				headerShown: false,
				tabBarStyle: {
					backgroundColor: palette.surface,
					borderTopColor: palette.border,
				},
				tabBarActiveTintColor: palette.accent,
				tabBarInactiveTintColor: palette.textMuted,
				sceneStyle: { backgroundColor: palette.bg },
			}}
		>
			<Tabs.Screen
				name="explore"
				options={{
					title: "Explore",
					tabBarIcon: ({ color, size }) => (
						<Ionicons name="compass" size={size} color={color} />
					),
				}}
			/>
			<Tabs.Screen
				name="my-events"
				options={{
					title: "My Events",
					tabBarIcon: ({ color, size }) => (
						<Ionicons name="calendar" size={size} color={color} />
					),
				}}
			/>
			<Tabs.Screen
				name="host"
				options={{
					title: "Host",
					// Hidden unless the signed-in member is a curator (or admin).
					href: isCurator ? "/(tabs)/host" : null,
					tabBarIcon: ({ color, size }) => (
						<Ionicons name="sparkles" size={size} color={color} />
					),
				}}
			/>
			<Tabs.Screen
				name="profile"
				options={{
					title: "Profile",
					tabBarIcon: ({ color, size }) => (
						<Ionicons name="person-circle" size={size} color={color} />
					),
				}}
			/>
		</Tabs>
	);
}
