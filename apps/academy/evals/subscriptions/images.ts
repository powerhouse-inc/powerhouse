import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { metadataField } from "../task-metadata.ts";
import { docker } from "./process.ts";

export const suite = resolve(import.meta.dirname, "..");
export const version = "6.4.0-next.19";
export function runtime(task: string) {
  const toml = readFileSync(join(suite, "tasks", task, "task.toml"), "utf8");
  return metadataField(toml, "requires_version") ?? version;
}

export function base(release: string) {
  return "ph-evals-base:published-" + release;
}

export function digest(dir: string) {
  const hash = createHash("sha256");
  function collect(root: string) {
    for (const file of readdirSync(root, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const path = join(root, file.name);
      if (file.isDirectory()) collect(path);
      else
        hash
          .update(path.slice(dir.length))
          .update("\0")
          .update(readFileSync(path))
          .update("\0");
    }
  }
  collect(dir);
  return hash.digest("hex");
}

// Execute the repository's real docs builder in a scratch copy of its layout.
// Its output goes under .runs, never into the framework's dist directory.
export function buildDocs(out: string) {
  const academy = resolve(suite, "..");
  const scratch = mkdtempSync(join(suite, ".runs/bundle-"));
  try {
    const cli = join(scratch, "clis/ph-cli");
    mkdirSync(join(scratch, "apps/academy"), { recursive: true });
    symlinkSync(
      join(academy, "docs-next"),
      join(scratch, "apps/academy/docs-next"),
      "dir",
    );
    for (const path of [
      "ph-cli/COMMANDS.md",
      "ph-cmd/COMMANDS.md",
      "ph-cli/docs-build",
    ])
      cpSync(
        resolve(academy, "../../clis", path),
        join(scratch, "clis", path),
        { recursive: true },
      );
    execFileSync(
      process.execPath,
      ["--import", "tsx", join(cli, "docs-build/main.ts")],
      { cwd: academy },
    );
    const docs = join(cli, "dist/docs");
    const hash = digest(docs);
    const target = join(out, "build", hash);
    cpSync(docs, join(target, "docs"), { recursive: true });
    cpSync(join(suite, "base/strip-docs.sh"), join(target, "strip-docs.sh"));
    return { hash, target };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export class Images {
  pending = new Map<string, Promise<string>>();
  out: string;
  docs: ReturnType<typeof buildDocs>;
  constructor(out: string) {
    this.out = out;
    mkdirSync(join(suite, ".runs"), { recursive: true });
    mkdirSync(join(out, "build"), { recursive: true });
    this.docs = buildDocs(out);
  }

  once(key: string, fn: () => Promise<string>) {
    if (!this.pending.has(key)) this.pending.set(key, fn());
    return this.pending.get(key)!;
  }

  async build(tag: string, context: string, body: string) {
    await docker(["build", "-t", tag, "-f", "-", context], {
      input: body + "\n",
      log: join(this.out, "build", tag.replace(":", "-") + ".log"),
      timeout: 1200,
    });
    return tag;
  }

  source(
    name: string,
    release: string,
    state = false,
    parents: string[] = [],
  ): Promise<string> {
    if (state && name === "project") return Promise.resolve(base(release));
    if (!/^[a-z0-9-]+$/.test(name) || parents.includes(name))
      throw new Error("Invalid state " + name);
    const tag =
      (state ? "ph-evals-state:" : "ph-evals-starter:") +
      name +
      (release === version ? "" : "-" + release);
    return this.once(tag, async () => {
      const dir = state
        ? join(suite, "states", name)
        : join(suite, "tasks", name, "environment");
      const body = readFileSync(join(dir, "Dockerfile"), "utf8");
      const from = /^FROM ph-evals-([\w-]+)$/m.exec(body);
      if (!from) throw new Error("No starter found for " + name);
      const parent = await this.source(
        from[1]!,
        release,
        true,
        state ? [...parents, name] : [],
      );
      if (
        body
          .replace(from[0], "")
          .split("\n")
          .every((line) => !line.trim() || line.trim().startsWith("#"))
      )
        return parent;
      return this.build(tag, dir, body.replace(from[0], "FROM " + parent));
    });
  }

  trial(name: string, condition: "docs" | "no-docs") {
    return this.once(name + "-" + condition, async () => {
      const parent = await this.source(name, runtime(name));
      const tag = "ph-evals-trial:" + parent.split(":")[1] + "-" + condition;
      // Run after ALL installs. No network access during a trial can restore
      // a removed page. Reset history in both arms, including untracked files.
      const strip = condition === "no-docs";
      const instructions = strip
        ? `COPY strip-docs.sh /opt/ph-evals/strip-docs.sh
RUN sh /opt/ph-evals/strip-docs.sh`
        : `COPY docs/ /tmp/docs-next/
RUN find / -xdev -type d -path '*/ph-cli/dist/docs' -prune -exec sh -c 'for d do rm -r "$d" && cp -R /tmp/docs-next "$d" || exit 1; done' sh {} + \\
    && diff -qr /tmp/docs-next node_modules/@powerhousedao/ph-cli/dist/docs \\
    && rm -rf /tmp/docs-next`;
      const body = `FROM ${parent}
WORKDIR /app/project
${instructions}
RUN rm -rf .git && git init -q && git add -A && git commit -qm "Trial starting project" \\
    && git update-ref refs/ph-evals/start HEAD`;
      return this.once(tag, () => this.build(tag, this.docs.target, body));
    });
  }
}
