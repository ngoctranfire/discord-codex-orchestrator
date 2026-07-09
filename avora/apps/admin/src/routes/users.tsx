import { api } from "@avora/backend/convex/_generated/api";
import { ROLE_LABELS, ROLES, type Role } from "@avora/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";

export const Route = createFileRoute("/users")({
	component: Users,
});

function Users() {
	const [roleFilter, setRoleFilter] = useState<Role | "all">("all");
	const users = useQuery(api.admin.listUsers, {
		role: roleFilter === "all" ? undefined : roleFilter,
	});
	const setRole = useMutation(api.admin.setRole);
	const setAccountStatus = useMutation(api.admin.setAccountStatus);
	const [error, setError] = useState("");

	const act = async (fn: () => Promise<unknown>) => {
		setError("");
		try {
			await fn();
		} catch (e) {
			setError(e instanceof Error ? e.message : "Action failed.");
		}
	};

	return (
		<>
			<h1>Members</h1>
			<p className="page-sub">
				Everyone on Avora — promote curators, appoint admins, suspend bad actors.
			</p>
			<div className="filters">
				<span className="muted">Role:</span>
				<select
					value={roleFilter}
					onChange={(e) => setRoleFilter(e.target.value as Role | "all")}
					style={{ width: 180 }}
				>
					<option value="all">All</option>
					{ROLES.map((r) => (
						<option key={r} value={r}>
							{ROLE_LABELS[r]}
						</option>
					))}
				</select>
			</div>
			{error && <p className="error">{error}</p>}
			{users === undefined ? (
				<p className="muted">Loading…</p>
			) : (
				<table>
					<thead>
						<tr>
							<th>Name</th>
							<th>Email</th>
							<th>Role</th>
							<th>Status</th>
							<th>Actions</th>
						</tr>
					</thead>
					<tbody>
						{users.map((user) => (
							<tr key={user.id}>
								<td>{user.name}</td>
								<td className="muted">{user.email}</td>
								<td>
									<span className={`badge ${user.role === "user" ? "" : "accent"}`}>
										{ROLE_LABELS[user.role]}
									</span>
								</td>
								<td>
									<span className={`badge ${user.status === "active" ? "success" : "danger"}`}>
										{user.status}
									</span>
								</td>
								<td>
									<div className="row-actions">
										{user.role === "user" && (
											<button
												onClick={() => act(() => setRole({ userId: user.id, role: "curator" }))}
											>
												Make curator
											</button>
										)}
										{user.role === "curator" && (
											<>
												<button
													onClick={() => act(() => setRole({ userId: user.id, role: "admin" }))}
												>
													Make admin
												</button>
												<button
													onClick={() => act(() => setRole({ userId: user.id, role: "user" }))}
												>
													Demote
												</button>
											</>
										)}
										{user.status === "active" ? (
											<button
												className="danger"
												onClick={() =>
													act(() => setAccountStatus({ userId: user.id, status: "suspended" }))
												}
											>
												Suspend
											</button>
										) : (
											<button
												onClick={() =>
													act(() => setAccountStatus({ userId: user.id, status: "active" }))
												}
											>
												Reinstate
											</button>
										)}
									</div>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</>
	);
}
