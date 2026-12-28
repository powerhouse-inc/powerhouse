import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";

it("serves published counts under the host prefix before and after a package reload", async () => {
  const basePath = "/clients/portfolio";
  const { server, origin } = await openSwitchboard({
    server: { basePath },
    auth: { enabled: true },
  });
  const path = "subgraphs/progress/milestones.ts";
  const original = await readFile(path, "utf8");
  const progress = async (id: string) => {
    const response = await fetch(
      `${origin}${basePath}/api/project/progress/${id}`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json/i);
    return response.json();
  };

  try {
    expect(await progress("elm")).toEqual({ completed: 1, total: 2 });
    expect(await progress("oak")).toEqual({ completed: 1, total: 1 });
    expect(await progress("empty")).toEqual({ completed: 0, total: 0 });
    const draft = randomUUID();
    await writeFile(
      path,
      original +
        `
milestones.push(
  { projectId: "elm", name: "Delivery", notes: "Cost", published: true, completed: true },
  { projectId: "oak", name: "Preflight", notes: "Private", published: false, completed: true },
  { projectId: "oak", name: "Release", notes: "Quiet", published: true, completed: false },
  { projectId: "${draft}", name: "Private pilot", notes: "Budget", published: false, completed: true },
);
`,
    );
    await vi.waitFor(
      async () => {
        expect(await progress("elm")).toEqual({ completed: 2, total: 3 });
        expect(await progress("oak")).toEqual({ completed: 1, total: 2 });
      },
      { interval: 100, timeout: 25_000 },
    );
    expect(await progress(draft)).toEqual({ completed: 0, total: 0 });
  } finally {
    await server.shutdown();
    await writeFile(path, original);
  }
}, 240_000);
