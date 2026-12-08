import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { commandFiles } from "../../../scripts/generate-commands-docs.js";

const read = (name: string) =>
  readFileSync(new URL(`../../../${name}`, import.meta.url), "utf-8");

describe("COMMANDS.json and COMMANDS.md", () => {
  it("match the registered commands: run `pnpm generate-docs` after changing a command", async () => {
    const files = await commandFiles();
    expect(JSON.parse(read("COMMANDS.json"))).toEqual(
      JSON.parse(files["COMMANDS.json"]),
    );
    expect(read("COMMANDS.md")).toBe(files["COMMANDS.md"]);
  });
});
