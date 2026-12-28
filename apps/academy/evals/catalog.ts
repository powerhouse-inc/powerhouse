// node evals/catalog.ts > evals/TASKS.md
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { suite } from "./subscriptions/images.ts";
import { catalog, type Task } from "./subscriptions/results.ts";

const tasks = catalog();
const main = tasks.filter((task) => task.scope === "docs-next");
const scored = new Set(main.map((task) => task.primary));
const primary = new Set(
  tasks.flatMap((task) => (task.primary ? [task.primary] : [])),
);
const named = new Set(tasks.flatMap((task) => task.pages));
const pages = new Map(
  readdirSync(resolve(suite, "../docs-next"), { recursive: true })
    .map(String)
    .map((name) => name.replaceAll("\\", "/"))
    .filter(
      (name) =>
        name.includes("/") && name.endsWith(".md") && !/(^|\/)_/.test(name),
    )
    .map((name) => [
      name.replace(/(^|\/)\d+-/g, "$1").replace(/\.md$/, ""),
      name,
    ]),
);
for (const page of named)
  if (!pages.has(page)) throw new Error("Unknown page " + page);

function section(heading: string, list: Task[]) {
  console.log("\n## " + heading + "\n");
  console.log(
    "| Request | What passing demonstrates | Main page | Mistakes to catch |",
  );
  console.log("| --- | --- | --- | --- |");
  for (const task of list) {
    const folder = "tasks/" + task.name;
    const page = task.primary
      ? "[" + task.primary + "](../docs-next/" + pages.get(task.primary) + ")"
      : "CLI only";
    const label = (task.id === task.name ? "" : task.id + " · ") + task.name;
    const checks = task.controls
      .filter((name) => name.startsWith("broken-"))
      .map((name) => name.slice("broken-".length))
      .map(
        (name) =>
          `[${name.replaceAll("-", " ")}](${folder}/solution/broken/${name}.sh)`,
      )
      .join(" · ");
    const tests = readdirSync(resolve(suite, folder, "tests"))
      .filter((file) => file.endsWith(".test.ts"))
      .map(
        (file) =>
          `[${file.replace(".test.ts", "").replaceAll("-", " ")}](${folder}/tests/${file})`,
      );
    console.log(
      `| [${label}](${folder}/instruction.md) | ${task.goal} ${tests.join(" · ")} | ${page} | ${checks} |`,
    );
  }
}

console.log("# Docs-next evaluation tasks\n");
console.log(
  `The ${tasks.length} requests cover ${new Set([...primary].map((id) => id.split("/")[0])).size} sections. The ${main.length} main-suite tasks target ${scored.size} of ${pages.size} pages directly. Including separate checks, ${primary.size} pages are primary targets and ${named.size} appear in a task’s reading list.\n`,
);
console.log(
  "Open a request for the developer’s brief, the grader for its acceptance tests or a mistake for the faulty implementation. Each mistake must compile, pass the project tests and fail the corresponding hidden check. D02 measures the CLI. E01 requires an older Studio release. Both are reported separately.",
);
console.log("\n## Coverage by section\n");
console.log(
  "| Section | Main-suite tasks | Pages targeted directly | Pages named anywhere | Pages in section |",
);
console.log("| --- | ---: | ---: | ---: | ---: |");
for (const name of new Set(
  [...pages.keys()].map((page) => page.split("/")[0]!),
)) {
  const belongs = (id: string) => id.startsWith(name + "/");
  const group = main.filter((t) => t.primary && belongs(t.primary));
  console.log(
    `| ${name} | ${group.length} | ${[...primary].filter(belongs).length} | ${[...named].filter(belongs).length} | ${[...pages.keys()].filter(belongs).length} |`,
  );
}
console.log(
  "\nEach task counts under one primary section. The page columns include the separate Studio check. A successful task can draw on multiple pages and does not establish the effect of any one page.",
);
section(
  "Original tasks",
  tasks.filter((task) => task.id === task.name),
);
for (const [group, title] of Object.entries({
  A: "Everyday app changes",
  B: "Data and interface changes",
  C: "Integrations and distribution",
  D: "Setup, deployment and end-to-end work",
  E: "Optional features and migration",
})) {
  const list = tasks.filter((task) => task.id.startsWith(group));
  if (list.length) section(group + " · " + title, list);
}
const supporting = [...pages].filter(
  ([id]) => named.has(id) && !primary.has(id),
);
if (supporting.length) {
  console.log("\n## Supporting pages without a dedicated task\n");
  console.log(
    `These ${supporting.length} pages may help with the linked requests. The grader cannot establish whether a developer needed a particular supporting page.\n`,
  );
  console.log("| Supporting page | Related requests |");
  console.log("| --- | --- |");
  for (const [id, file] of supporting) {
    const related = tasks
      .filter((task) => task.pages.includes(id))
      .map((task) => `[${task.id}](tasks/${task.name}/instruction.md)`);
    console.log(`| [${id}](../docs-next/${file}) | ${related.join(" · ")} |`);
  }
}
const unmentioned = [...pages].filter(([id]) => !named.has(id));
if (unmentioned.length) {
  console.log("\n## Pages outside the task reading lists\n");
  for (const [id, file] of unmentioned)
    console.log("- [" + id + "](../docs-next/" + file + ")");
}
