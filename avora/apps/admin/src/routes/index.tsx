import { api } from "@avora/backend/convex/_generated/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";

export const Route = createFileRoute("/")({
	component: Dashboard,
});

function Dashboard() {
	const stats = useQuery(api.admin.overview, {});

	return (
		<>
			<h1>Dashboard</h1>
			<p className="page-sub">A live pulse on the Avora community.</p>
			{stats === undefined ? (
				<p className="muted">Loading…</p>
			) : (
				<div className="stat-grid">
					<Stat label="Members" value={stats.totalMembers} />
					<Stat label="Curators" value={stats.curators} />
					<Stat label="Admins" value={stats.admins} />
					<Stat label="Pending applications" value={stats.pendingApplications} />
					<Stat label="Upcoming events" value={stats.upcomingEvents} />
					<Stat label="Published events" value={stats.publishedEvents} />
					<Stat label="All events" value={stats.totalEvents} />
					<Stat label="Suspended accounts" value={stats.suspended} />
				</div>
			)}
		</>
	);
}

function Stat({ label, value }: { label: string; value: number }) {
	return (
		<div className="stat">
			<div className="value">{value}</div>
			<div className="label">{label}</div>
		</div>
	);
}
