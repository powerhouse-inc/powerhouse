import type { DefinitionCheckReport } from "@powerhousedao/shared/document-model";
import { fork } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type {
  DefinitionsProfile,
  DefinitionsArguments,
  DefinitionsReply,
} from "../../model/definitions-worker.js";
import type { BuildSession } from "../staging/session.js";
import { BuildRefusal } from "../pipeline/steps.js";
import type { StandardBuildStep } from "./context.js";

/**
 * The built worker beside ph-cli's own code. Run from source (under vitest),
 * the TypeScript worker through tsx, so a test runs the current source.
 */
function definitionsWorker(): { path: string; execArgv: string[] } {
  const root = dirname(
    createRequire(import.meta.url).resolve(
      "@powerhousedao/ph-cli/package.json",
    ),
  );
  if (!import.meta.url.endsWith(".ts")) {
    return { path: join(root, "dist", "definitions-worker.mjs"), execArgv: [] };
  }
  return {
    path: join(root, "src", "services", "model", "definitions-worker.ts"),
    execArgv: ["--import", import.meta.resolve("tsx")],
  };
}

/**
 * Runs the definition check in a child process: the package's own modules
 * can exit, hang or start timers there without reaching the build. A child
 * that ends without a reply, outlives `timeoutMs` or outlives a stop of the
 * build is killed, and the reply says why the check could not run.
 */
export function checkInChild<P extends DefinitionsProfile>(
  projectRoot: string,
  profile: P,
  session: BuildSession,
  timeoutMs: number,
  args: DefinitionsArguments = {},
): Promise<DefinitionsReply<P>> {
  const worker = definitionsWorker();
  return new Promise((resolve) => {
    let reply: DefinitionsReply<P> | undefined;
    let killedFor: string | undefined;
    // The package's modules print to the build's stderr, as under `ph model`.
    const { against, indexProfile, outDir, stage, expectedDigest } = args;
    const child = fork(
      worker.path,
      [
        projectRoot,
        profile,
        JSON.stringify({
          against,
          indexProfile,
          outDir,
          stage,
          expectedDigest,
        }),
      ],
      {
        cwd: projectRoot,
        execArgv: worker.execArgv,
        stdio: ["ignore", 2, 2, "ipc"],
      },
    );
    const kill = (why: string) => {
      killedFor ??= why;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(
      () => kill(`the check did not finish within ${timeoutMs / 1000} seconds`),
      timeoutMs,
    );
    // Synchronous, inside the signal handler: a worker stuck in a loop
    // cannot notice its parent is gone, so it must die before the parent.
    const unwatch = session.onCancel(() => kill("the build was stopped"));
    if (session.stopped()) kill("the build was stopped");
    const settle = (settled: DefinitionsReply<P>) => {
      clearTimeout(timer);
      unwatch();
      resolve(settled);
    };
    child.on("message", (message) => {
      reply ??= message as DefinitionsReply<P>;
    });
    child.on("error", (error) => {
      kill(error.message);
      settle({ ok: false, message: error.message });
    });
    child.on("exit", (code, signal) => {
      settle(
        reply ?? {
          ok: false,
          message:
            killedFor ??
            `the check ${signal ? `was stopped by ${signal}` : `exited with code ${code}`} before it reported`,
        },
      );
    });
  });
}

/** The definitions worker is the only process that imports the package.
 * Index errors stop ordinary builds too, before stale plans can be emitted.
 */
export function definitionsStepWithin(timeoutMs: number): StandardBuildStep {
  return {
    id: "definitions",
    after: ["typecheck"],
    run: async ({ args, checkDefinitions, projectRoot, session, findings }) => {
      if (!args.release && !checkDefinitions && !findings.managedIndexes)
        return;
      const checksIndexes =
        findings.managedIndexes ||
        args.indexProfile !== undefined ||
        args.against !== undefined ||
        existsSync(join(projectRoot, "indexes"));
      if (!args.release) {
        const { resolveDefinitionSelection } =
          await import("document-model/tooling");
        const selection = resolveDefinitionSelection({
          configFile: join(projectRoot, "powerhouse.config.json"),
          allowMissingConfig: true,
        });
        if (selection.status === "skipped" && !checksIndexes) return;
      }
      const { renderCheckReport } = await import("../../model/render.js");
      const printReport = (report: DefinitionCheckReport) => {
        const text = renderCheckReport(report);
        if (report.diagnostics.length > 0) {
          console.warn(
            `⚠ The definition check reported problems; the build goes on:\n${text}`,
          );
        } else {
          console.log(`✔ ${text}`);
        }
      };
      console.log("\n▶ Checking document model definitions...");
      if (!args.release) {
        const edit = await checkInChild(
          projectRoot,
          "edit",
          session,
          timeoutMs,
          args,
        );
        if (edit.ok) {
          findings.indexManifest = edit.indexManifest;
          if (
            edit.result.diagnostics.some(
              (d) =>
                d.severity === "error" && d.code.startsWith("PH-DM-INDEX-"),
            ) ||
            ((edit.indexManifest || checksIndexes) &&
              ["invalid", "failed"].includes(edit.result.status))
          ) {
            throw new BuildRefusal(
              `✘ Index definition checks stopped the build:\n${renderCheckReport(edit.result)}`,
              edit.result.status === "failed" ? 2 : 1,
            );
          }
          printReport(edit.result);
        } else if (checksIndexes)
          throw new BuildRefusal(
            `✘ The index definition check could not run: ${edit.message}`,
            2,
          );
        else
          console.warn(`⚠ The definition check could not run: ${edit.message}`);
        return;
      }
      const release = await checkInChild(
        projectRoot,
        "release",
        session,
        timeoutMs,
        args,
      );
      if (!release.ok) {
        throw new BuildRefusal(
          `✘ The definition check could not run: ${release.message}`,
          checksIndexes ? 2 : 1,
        );
      }
      const { status } = release.result.report;
      if (status === "invalid" || status === "failed") {
        throw new BuildRefusal(
          `✘ The release definition check stopped the build:\n${renderCheckReport(release.result.report)}`,
          status === "failed" && (checksIndexes || release.indexManifest)
            ? 2
            : 1,
        );
      }
      findings.indexManifest = release.indexManifest;
      findings.release = release.result;
      printReport(release.result.report);
    },
  };
}

export const definitionsStep = definitionsStepWithin(5 * 60_000);
