import { describe, expect, it } from "vitest";
import {
  hostSessionAuthority,
  hostSessionDaysProblem,
  hostSessionGrantProblem,
  hostSessionLabel,
  hostSessionLabelParts,
  hostSessionLabelProblem,
  signedCredentialProblem,
} from "./host-session-grant.js";

/* What every signer of a host session's credential checks before it signs
   (F3e part 2): the lifetime and the label, whatever the switchboard said. */

describe("a host session's days", () => {
  it("are a whole number from 1 to 30", () => {
    for (const days of [1, 7, 30]) {
      expect(hostSessionDaysProblem(days), String(days)).toBeUndefined();
    }
    for (const days of [0, 31, 36500, 1.5, -1, Number.NaN, "30", undefined]) {
      expect(hostSessionDaysProblem(days), String(days)).toMatch(
        /a whole number of days from 1 to 30/,
      );
    }
  });
});

describe("a host session's label", () => {
  it("is short and printable, without spaces around it, and no did", () => {
    for (const label of ["billing", "ci script", "x".repeat(64)]) {
      expect(hostSessionLabelProblem(label), label).toBeUndefined();
    }
    for (const label of [
      "",
      " billing",
      "billing ",
      "x".repeat(65),
      "did:key:zX",
      "bill\ning",
      "bill\u0000ing",
      42,
      undefined,
    ]) {
      expect(hostSessionLabelProblem(label), String(label)).toMatch(
        /breaks the label rules/,
      );
    }
  });
});

describe("a grant a signer signs", () => {
  const authority = "sb.example.com";
  it("has both in the rules, and its label names the host it is approved at", () => {
    expect(
      hostSessionGrantProblem({
        label: "ci · sb.example.com",
        days: 30,
        authority,
      }),
    ).toBeUndefined();
    expect(
      hostSessionGrantProblem({
        label: "ci · sb.example.com",
        days: 36500,
        authority,
      }),
    ).toMatch(/36500 days/);
    expect(
      hostSessionGrantProblem({
        label: "did:x · sb.example.com",
        days: 7,
        authority,
      }),
    ).toMatch(/label rules/);
    expect(
      hostSessionGrantProblem({ label: "ci", days: 7, authority }),
    ).toMatch(/names no host/);
  });

  it("is refused when its label names another host: the relay's, or one a client wrote", () => {
    // A hostile host relays another host's grant: its label names that host.
    expect(
      hostSessionGrantProblem({
        label: "billing · victim.example",
        days: 7,
        authority: "relay.example",
      }),
    ).toBe(
      'the label "billing · victim.example" names victim.example, not relay.example, where it is approved: approving it would let relay.example sign as you at victim.example',
    );
    // The authority is the last part: one a client put before it is label.
    expect(
      hostSessionGrantProblem({
        label: "billing · relay.example · victim.example",
        days: 7,
        authority: "relay.example",
      }),
    ).toMatch(/names victim\.example, not relay\.example/);
  });
});

describe("the host's part of a label", () => {
  it("is the authority of its issuer, appended after the asked label", () => {
    expect(hostSessionAuthority("https://SB.example.com:443/base")).toBe(
      "sb.example.com",
    );
    expect(hostSessionAuthority("http://localhost:4001")).toBe(
      "localhost:4001",
    );
    expect(hostSessionAuthority("http://[::1]:4001")).toBe("[::1]:4001");
    expect(hostSessionAuthority("http://sb.example.com.:8080/")).toBe(
      "sb.example.com:8080",
    );
    expect(hostSessionAuthority("javascript:alert(1)")).toBeUndefined();
    expect(hostSessionLabel("billing", "localhost:4001")).toBe(
      "billing · localhost:4001",
    );
    expect(hostSessionLabelParts("billing · localhost:4001")).toEqual({
      label: "billing",
      authority: "localhost:4001",
    });
    expect(hostSessionLabelParts("billing")).toBeUndefined();
    expect(hostSessionLabelParts("billing · not a host")).toBeUndefined();
  });

  it("cannot be written by the client: an asked label holds no ·", () => {
    expect(hostSessionLabelProblem("billing · relay.example")).toMatch(
      /label rules/,
    );
  });

  it("leaves a plain label to a key that signs any credential", () => {
    expect(
      signedCredentialProblem({ label: "connect", days: 30 }),
    ).toBeUndefined();
    expect(
      signedCredentialProblem({ label: "ci · sb.example.com", days: 7 }),
    ).toBeUndefined();
    expect(signedCredentialProblem({ label: "ci", days: 36500 })).toMatch(
      /36500/,
    );
    expect(
      signedCredentialProblem({ label: "did:x · sb.example.com", days: 7 }),
    ).toMatch(/label rules/);
  });
});
