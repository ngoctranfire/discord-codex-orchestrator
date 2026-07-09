import { ConvexAuthProvider } from "@convex-dev/auth/react";
import {
	createRootRoute,
	HeadContent,
	Outlet,
	Scripts,
} from "@tanstack/react-router";
import { ConvexReactClient } from "convex/react";
import type { ReactNode } from "react";
import { AdminShell } from "../AdminShell";
import appCss from "../styles.css?url";

const convexUrl = (import.meta.env.VITE_CONVEX_URL as string | undefined) ?? "";
if (!convexUrl) {
	console.warn("VITE_CONVEX_URL is not set — copy .env.example to .env.local");
}
// Fall back to a syntactically valid placeholder so the shell still renders
// (with a console warning) when the env var is missing.
const convex = new ConvexReactClient(
	convexUrl || "https://placeholder.convex.cloud",
	{ unsavedChangesWarning: false },
);

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1" },
			{ title: "Avora Admin" },
		],
		links: [{ rel: "stylesheet", href: appCss }],
	}),
	shellComponent: RootDocument,
	component: RootComponent,
});

function RootComponent() {
	return (
		<ConvexAuthProvider client={convex}>
			<AdminShell>
				<Outlet />
			</AdminShell>
		</ConvexAuthProvider>
	);
}

function RootDocument({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				<HeadContent />
			</head>
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	);
}
