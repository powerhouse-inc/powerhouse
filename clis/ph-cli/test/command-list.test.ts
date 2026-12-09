import { buildHostsTemplates } from "@powerhousedao/codegen/templates";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RUN, commandFiles } from "../scripts/generate-commands-docs.js";

const read = (name: string) =>
  readFileSync(new URL(`../${name}`, import.meta.url), "utf-8");

describe("COMMANDS.json and COMMANDS.md", () => {
  it("match the registered commands: run `pnpm generate-docs` after changing a command", async () => {
    const files = await commandFiles();
    expect(JSON.parse(read("COMMANDS.json"))).toEqual(
      JSON.parse(files["COMMANDS.json"]),
    );
    expect(read("COMMANDS.md")).toBe(files["COMMANDS.md"]);
  });

  it("list the runners of every host `ph init` scaffolds", () => {
    const scaffolded = Object.keys(buildHostsTemplates("demo"))
      .filter((key) => key.endsWith("Host"))
      .map((key) => key.slice(0, -"Host".length));
    expect(Object.keys(RUN.hosts).sort()).toEqual(scaffolded.sort());
  });
});
