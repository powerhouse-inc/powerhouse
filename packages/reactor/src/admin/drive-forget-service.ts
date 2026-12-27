import { v4 as uuidv4 } from "uuid";
import { buildSingleJobMeta } from "../core/utils.js";
import type { IEventBus } from "../events/interfaces.js";
import { ReactorEventTypes, type JobPendingEvent } from "../events/types.js";
import type { IJobTracker } from "../job-tracker/interfaces.js";
import type { IQueue } from "../queue/interfaces.js";
import type { Job } from "../queue/types.js";
import { JobAwaiter } from "../shared/awaiter.js";
import { JobStatus, type JobInfo } from "../shared/types.js";

/** The only origin of a forget job. */
export class DriveForgetService {
  constructor(
    private readonly queue: IQueue,
    private readonly jobTracker: IJobTracker,
    private readonly eventBus: IEventBus,
  ) {}

  /** Resolves once the deleted drive is erased here; throws when it is not. */
  async forget(driveId: string, branch: string): Promise<void> {
    const jobId = uuidv4();
    const createdAtUtcIso = new Date().toISOString();
    const meta = buildSingleJobMeta(jobId, {});
    const job: Job = {
      id: jobId,
      kind: "forget",
      documentId: driveId,
      scope: "document",
      branch,
      actions: [],
      operations: [],
      createdAt: createdAtUtcIso,
      queueHint: [],
      maxRetries: 3,
      errorHistory: [],
      meta,
    };
    const pending: JobInfo = {
      id: jobId,
      documentId: driveId,
      status: JobStatus.PENDING,
      createdAtUtcIso,
      consistencyToken: { version: 1, createdAtUtcIso, coordinates: [] },
      meta,
    };
    this.jobTracker.registerJob(pending);
    const awaiter = new JobAwaiter(this.eventBus, (id) =>
      Promise.resolve(this.jobTracker.getJobStatus(id) ?? pending),
    );
    try {
      const finished = awaiter.waitForJob(jobId);
      const event: JobPendingEvent = { jobId, jobMeta: meta };
      this.eventBus.emit(ReactorEventTypes.JOB_PENDING, event).catch(() => {
        // Ignored, as the reactor ignores it for every other job.
      });
      this.queue.enqueue(job).catch(() => {
        // A dispatch failure surfaces on the job, as for every other job.
      });
      const { status, error } = await finished;
      if (status === JobStatus.FAILED) {
        throw new Error(
          `Could not forget drive ${driveId}: ${error?.message ?? "unknown error"}`,
        );
      }
    } finally {
      awaiter.shutdown();
    }
  }
}
