import { api } from "@avora/backend/convex/_generated/api";
import { useAuthActions } from "@convex-dev/auth/react";
import { Link } from "@tanstack/react-router";
import {
	Authenticated,
	AuthLoading,
	Unauthenticated,
	useQuery,
} from "convex/react";
import { type FormEvent, type ReactNode, useState } from "react";

/**
 * Wraps every page: shows a login screen when signed out, a "no access" screen
 * for non-admins, and the sidebar shell for admins.
 */
export function AdminShell({ children }: { children: ReactNode }) {
	return (
		<>
			<AuthLoading>
				<div className="login">
					<p className="muted">Loading…</p>
				</div>
			</AuthLoading>
			<Unauthenticated>
				<Login />
			</Unauthenticated>
			<Authenticated>
				<AdminGate>{children}</AdminGate>
			</Authenticated>
		</>
	);
}

function Login() {
	const { signIn } = useAuthActions();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	const submit = async (e: FormEvent) => {
		e.preventDefault();
		setError("");
		setBusy(true);
		try {
			await signIn("password", { email, password, flow: "signIn" });
		} catch {
			setError("Could not sign in. Check your email and password.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="login">
			<form className="login-card" onSubmit={submit}>
				<h1>
					Avora <span style={{ color: "var(--accent)" }}>Admin</span>
				</h1>
				<p className="muted" style={{ textAlign: "center", margin: 0 }}>
					Sign in with your admin account.
				</p>
				<input
					type="email"
					placeholder="Email"
					value={email}
					onChange={(e) => setEmail(e.target.value)}
					required
				/>
				<input
					type="password"
					placeholder="Password"
					value={password}
					onChange={(e) => setPassword(e.target.value)}
					required
				/>
				{error && <p className="error">{error}</p>}
				<button className="primary" type="submit" disabled={busy}>
					{busy ? "Signing in…" : "Sign in"}
				</button>
			</form>
		</div>
	);
}

function AdminGate({ children }: { children: ReactNode }) {
	const { signOut } = useAuthActions();
	const me = useQuery(api.users.me, {});

	if (me === undefined) {
		return (
			<div className="login">
				<p className="muted">Loading…</p>
			</div>
		);
	}
	if (!me || me.role !== "admin") {
		return (
			<div className="login">
				<div className="login-card">
					<h1>No access</h1>
					<p className="muted" style={{ textAlign: "center" }}>
						{me ? `${me.email} is not an admin.` : "This account no longer exists."}{" "}
						Ask an existing admin to promote you, or run{" "}
						<code>npx convex run seed:promoteAdmin</code>.
					</p>
					<button onClick={() => void signOut()}>Sign out</button>
				</div>
			</div>
		);
	}

	return (
		<div className="shell">
			<aside className="sidebar">
				<div className="wordmark">
					Avora <span>Admin</span>
				</div>
				<Link className="nav-link" to="/">
					Dashboard
				</Link>
				<Link className="nav-link" to="/users">
					Members
				</Link>
				<Link className="nav-link" to="/applications">
					Curator applications
				</Link>
				<Link className="nav-link" to="/events">
					Events
				</Link>
				<div className="sidebar-footer">
					<span>{me.email}</span>
					<button onClick={() => void signOut()}>Sign out</button>
				</div>
			</aside>
			<main className="main">{children}</main>
		</div>
	);
}
