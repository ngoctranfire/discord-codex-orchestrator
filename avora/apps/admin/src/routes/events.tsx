import { api } from "@avora/backend/convex/_generated/api";
import type { Id } from "@avora/backend/convex/_generated/dataModel";
import { EVENT_CATEGORY_LABELS, formatEventTime } from "@avora/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";

export const Route = createFileRoute("/events")({
	component: Events,
});

const STATUS_BADGE: Record<string, string> = {
	draft: "warning",
	published: "success",
	cancelled: "danger",
	completed: "",
};

function Events() {
	const events = useQuery(api.admin.listEvents, {});
	const cancel = useMutation(api.events.cancel);
	const [error, setError] = useState("");

	const cancelEvent = async (eventId: Id<"events">) => {
		setError("");
		if (!window.confirm("Cancel this event? Guests will see it as cancelled.")) return;
		try {
			await cancel({ eventId });
		} catch (e) {
			setError(e instanceof Error ? e.message : "Could not cancel the event.");
		}
	};

	return (
		<>
			<h1>Events</h1>
			<p className="page-sub">Every event on the platform, across all curators.</p>
			{error && <p className="error">{error}</p>}
			{events === undefined ? (
				<p className="muted">Loading…</p>
			) : (
				<table>
					<thead>
						<tr>
							<th>Event</th>
							<th>Category</th>
							<th>Curator</th>
							<th>When</th>
							<th>Guests</th>
							<th>Status</th>
							<th>Actions</th>
						</tr>
					</thead>
					<tbody>
						{events.map((event) => (
							<tr key={event.id}>
								<td>{event.title}</td>
								<td className="muted">{EVENT_CATEGORY_LABELS[event.category]}</td>
								<td className="muted">{event.curatorName}</td>
								<td className="muted">{formatEventTime(event.startsAt)}</td>
								<td className="muted">
									{event.attendeeCount}/{event.capacity}
								</td>
								<td>
									<span className={`badge ${STATUS_BADGE[event.status] ?? ""}`}>
										{event.status}
									</span>
								</td>
								<td>
									{(event.status === "draft" || event.status === "published") && (
										<button className="danger" onClick={() => void cancelEvent(event.id)}>
											Cancel
										</button>
									)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</>
	);
}
