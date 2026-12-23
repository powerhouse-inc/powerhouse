import { describe, expect, it } from "vitest";
import { connectViewportFitPlugin } from "./viewport-fit.js";

const transform = connectViewportFitPlugin().transformIndexHtml as unknown as (
  html: string,
) => string;

describe("connectViewportFitPlugin", () => {
  it("adds viewport-fit=cover to a project's page", () => {
    expect(
      transform(
        `<head><meta name="viewport" content="width=device-width, initial-scale=1" /></head>`,
      ),
    ).toBe(
      `<head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" /></head>`,
    );
  });

  it("reads a tag written over several lines", () => {
    expect(
      transform(`<meta\n  name="viewport"\n  content="width=device-width"\n/>`),
    ).toContain(`content="width=device-width, viewport-fit=cover"`);
  });

  it.each(["auto", "cover"])("keeps a page's own viewport-fit=%s", (fit) => {
    const html = `<meta name="viewport" content="width=device-width, viewport-fit=${fit}" />`;
    expect(transform(html)).toBe(html);
  });

  it("leaves a page without the tag alone", () => {
    expect(transform("<head></head>")).toBe("<head></head>");
  });
});
