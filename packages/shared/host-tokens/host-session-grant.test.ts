import { describe, expect, it } from "vitest";
import {
  holdsUnshowable,
  hostSessionAskedLabelProblem,
  hostSessionAuthority,
  hostSessionDaysProblem,
  hostSessionGrantProblem,
  hostSessionLabel,
  hostSessionLabelParts,
  hostSessionLabelProblem,
  hostSessionLabelRoom,
  showableText,
  signedCredentialProblem,
} from "./host-session-grant.js";

const escape = (char: string) =>
  `U+${char.codePointAt(0)!.toString(16).padStart(4, "0")}`;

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

  it("holds nothing a person cannot see or that changes how it reads: controls, format and line-break characters", () => {
    for (const code of [
      0x9b, // C1: a terminal's CSI
      0x85,
      0x200b, // zero-width space
      0x200d,
      0x200e,
      0x202e, // right-to-left override
      0x2066,
      0x2069,
      0xfeff,
      0xad,
      0x2028,
      0x2029,
    ]) {
      const char = String.fromCodePoint(code);
      const label = `bill${char}ing`;
      expect(hostSessionLabelProblem(label), escape(char)).toMatch(
        /breaks the label rules/,
      );
      // The refusal quotes it so it shows.
      expect(hostSessionLabelProblem(label)).toContain(
        `\\u{${char.codePointAt(0)!.toString(16)}}`,
      );
    }
    // Other scripts and spaces inside are labels.
    for (const label of ["facturación", "請求書", "q4 report"]) {
      expect(hostSessionLabelProblem(label), label).toBeUndefined();
    }
  });

  it("holds no dot that reads as the separator's", () => {
    for (const code of [0xb7, 0x387, 0x2022, 0x2219, 0x22c5, 0x30fb, 0xff65]) {
      const dot = String.fromCodePoint(code);
      expect(
        hostSessionLabelProblem(`billing ${dot} relay.example`),
        escape(dot),
      ).toMatch(/breaks the label rules/);
    }
  });

  it("fits with the host's name in 64 characters, Renown's console's most", () => {
    // 28 characters of host name leave 64 - 3 - 28 = 33 for the label.
    const authority = "switchboard.staging.vetra.io";
    expect(hostSessionLabelRoom(authority)).toBe(33);
    expect(
      hostSessionAskedLabelProblem("x".repeat(33), authority),
    ).toBeUndefined();
    expect(hostSessionAskedLabelProblem("x".repeat(45), authority)).toBe(
      `the label "${"x".repeat(45)}" is 45 characters, and ${authority} leaves room for 33: "<label> · ${authority}" is at most 64 characters, what Renown's console shows`,
    );
    // A name that leaves none.
    expect(hostSessionAskedLabelProblem("x", "h".repeat(61))).toMatch(
      /leaves no room for a label/,
    );
    // The rules come first.
    expect(hostSessionAskedLabelProblem("did:x", authority)).toMatch(
      /label rules/,
    );
  });

  it("drops what cannot be shown from text another party wrote", () => {
    expect(showableText("\u{1b}[2Kok\u{202e}\u{200b}\u{85} done")).toBe(
      "[2Kok done",
    );
    expect(holdsUnshowable("curl\u001b")).toBe(true);
    expect(holdsUnshowable("Claude Code")).toBe(false);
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
    // Longer than Renown's console shows: no signer signs it.
    const long = `${"x".repeat(48)} · ${authority}`;
    expect(long.length).toBe(65);
    expect(
      hostSessionGrantProblem({ label: long, days: 7, authority }),
    ).toMatch(/leaves room for 47/);
    expect(signedCredentialProblem({ label: long, days: 7 })).toMatch(
      /leaves room for 47/,
    );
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
