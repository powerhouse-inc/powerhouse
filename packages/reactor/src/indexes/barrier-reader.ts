import type { JobInfo } from "../shared/types.js";
import { subjectFor } from "./access.js";
import { filterIndexJob } from "./barrier.js";
import { trustedIndexContext } from "./client.js";
import type { IModelIndexClient } from "./types.js";

export async function readIndexCallerJob(
  client: IModelIndexClient,
  jobId: string,
  signal?: AbortSignal,
): Promise<JobInfo> {
  const context = trustedIndexContext(client);
  const job = await context.parts.reactor.getJobStatus(jobId, signal);
  return filterIndexJob(job, subjectFor(context));
}
