/**
 * Production server for the admin portal, running natively on the Bun runtime.
 *
 *   bun run build   # vite build → dist/
 *   bun run start   # Bun.serve over dist/
 *
 * TanStack Start's build output is a WinterCG fetch handler (dist/server/server.js),
 * so Bun serves it directly — no Node adapter needed.
 */
import server from "./dist/server/server.js";

const CLIENT_DIR = new URL("./dist/client", import.meta.url).pathname;
const port = Number(process.env.PORT ?? 5173);

Bun.serve({
	port,
	async fetch(request) {
		const url = new URL(request.url);

		// Hashed build assets are immutable; everything else falls through to SSR.
		if (url.pathname.startsWith("/assets/") || url.pathname === "/favicon.ico") {
			const file = Bun.file(CLIENT_DIR + url.pathname);
			if (await file.exists()) {
				return new Response(file, {
					headers: { "cache-control": "public, max-age=31536000, immutable" },
				});
			}
		}

		const response = await server.fetch(request);
		// The handler may return h3's Node-compat Response subclass, which
		// Bun.serve rejects; re-wrap it as a native Response (body streams through).
		if (response.constructor === Response) return response;
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers,
		});
	},
});

console.log(`Avora admin listening on http://localhost:${port}`);
