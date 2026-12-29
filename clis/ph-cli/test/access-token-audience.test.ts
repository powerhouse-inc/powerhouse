import { describe, expect, it } from "vitest";
import {
  accessTokenAudience,
  NO_AUDIENCE_WARNING,
} from "../src/commands/access-token.js";

// `ph access-token` names the host its token is for (F3g): a 6.4 host, and
// the package registry, refuse one that names none, so leaving it out takes
// an explicit --no-audience, and is warned about.

describe("ph access-token's audience", () => {
  it("is the host --audience names", () => {
    expect(
      accessTokenAudience({ audience: " http://localhost:4001 " }),
    ).toEqual({ aud: "http://localhost:4001" });
  });

  it("is required: without it, the command says how to name one", () => {
    const refused = accessTokenAudience({});
    expect("error" in refused && refused.error).toMatch(/--audience <url>/);
    expect(accessTokenAudience({ audience: "  " })).toHaveProperty("error");
  });

  it("is none only on purpose, with --no-audience, and warned about", () => {
    expect(accessTokenAudience({ noAudience: true })).toEqual({
      aud: undefined,
    });
    expect(NO_AUDIENCE_WARNING).toMatch(/names no host/);
    expect(
      accessTokenAudience({ audience: "sb.example", noAudience: true }),
    ).toHaveProperty("error");
  });
});
