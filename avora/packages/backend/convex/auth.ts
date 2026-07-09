import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
	providers: [
		Password({
			profile(params) {
				return {
					email: params.email as string,
					name: typeof params.name === "string" ? params.name : "",
					// Everyone starts as a regular member; admins promote curators.
					role: "user" as const,
					status: "active" as const,
				};
			},
		}),
	],
});
