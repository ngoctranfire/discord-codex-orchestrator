import { api } from "@avora/backend/convex/_generated/api";
import type { Id } from "@avora/backend/convex/_generated/dataModel";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";

export const Route = createFileRoute("/applications")({
	component: Applications,
});

function Applications() {
	const applications = useQuery(api.admin.listCuratorApplications, {});
	const review = useMutation(api.admin.reviewCuratorApplication);
	const [error, setError] = useState("");

	const decide = async (applicationId: Id<"curatorApplications">, approve: boolean) => {
		setError("");
		try {
			await review({ applicationId, approve });
		} catch (e) {
			setError(e instanceof Error ? e.message : "Review failed.");
		}
	};

	return (
		<>
			<h1>Curator applications</h1>
			<p className="page-sub">
				Members who want to host. Approving one makes them a curator immediately.
			</p>
			{error && <p className="error">{error}</p>}
			{applications === undefined ? (
				<p className="muted">Loading…</p>
			) : applications.length === 0 ? (
				<p className="muted">No pending applications. 🎉</p>
			) : (
				applications.map((app) => (
					<div className="card" key={app.id}>
						<strong>{app.applicant?.name ?? "Member"}</strong>{" "}
						<span className="muted">{app.applicantEmail}</span>
						<p className="pitch">{app.pitch}</p>
						<p className="muted" style={{ fontSize: 13 }}>
							Applied {new Date(app.submittedAt).toLocaleDateString()}
						</p>
						<div className="row-actions">
							<button className="primary" onClick={() => void decide(app.id, true)}>
								Approve
							</button>
							<button className="danger" onClick={() => void decide(app.id, false)}>
								Decline
							</button>
						</div>
					</div>
				))
			)}
		</>
	);
}
