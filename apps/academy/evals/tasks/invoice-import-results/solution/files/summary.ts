import type { JobResultSummary, JobStatus } from "@powerhousedao/reactor";

type Row = { status: "Saved" } | { status: "Rejected"; reason: string };

export type ImportSummary =
  | { status: "Pending"; rows: [] }
  | { status: "Complete"; rows: Row[] }
  | { status: "Failed"; rows: []; error: string };

type Job = {
  status: JobStatus;
  result: Pick<JobResultSummary, "actions"> | null;
  error: string | null;
};

export async function importSummary(
  endpoint: string,
  jobId: string,
): Promise<ImportSummary> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: `query Import($jobId: String!) {
        jobStatus(jobId: $jobId) { status result error }
      }`,
      variables: { jobId },
    }),
  });
  const { data } = (await response.json()) as { data: { jobStatus: Job } };
  const job = data.jobStatus;
  if (job.status === "FAILED") {
    return { status: "Failed", rows: [], error: job.error ?? "Import failed" };
  }
  if (job.status !== "READ_READY" || !job.result)
    return { status: "Pending", rows: [] };
  return {
    status: "Complete",
    rows: job.result.actions.map((action) =>
      action.kind === "applied"
        ? { status: "Saved" }
        : {
            status: "Rejected",
            reason: action.kind === "denied" ? action.reason : action.message,
          },
    ),
  };
}
