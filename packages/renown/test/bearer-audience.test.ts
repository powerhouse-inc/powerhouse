import { describe, expect, it } from "vitest";
import {
  BEARER_AUDIENCE_CLAIM,
  bearerAudienceOf,
  bearerExpiresAt,
  createBearerAudiences,
  isPreAudienceRefusal,
} from "../src/bearer-audience.js";
import { MemoryKeyStorage, RenownCryptoBuilder } from "../src/crypto/index.js";
import type { BearerRefusal } from "../src/bearer-audience.js";
import { verifyAuthCredential } from "../src/credential.js";
import {
  createAuthBearerToken,
  NAMELESS_BEARER_MAX_SECONDS,
  verifyAuthBearerToken,
} from "../src/utils.js";

async function crypto() {
  return new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();
}

/** A bearer as a 6.3 client minted it: no marker. */
async function unmarked(aud?: string): Promise<string> {
  const key = await crypto();
  const { createVerifiableCredentialJwt } = await import("did-jwt-vc");
  return createVerifiableCredentialJwt(
    {
      sub: key.did,
      vc: {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential"],
        credentialSubject: { chainId: 1, networkId: "eip155", address: "0x1" },
      },
      ...(aud ? { aud } : {}),
    },
    key.issuer,
    { expiresIn: 60 },
  );
}

async function verdict(token: string, audiences: string[]) {
  const reasons: BearerRefusal[] = [];
  const verified = await verifyAuthBearerToken(token, {
    audiences,
    onRefused: (reason) => reasons.push(reason),
  });
  return { ok: verified !== false, reasons };
}

describe("bearerAudienceOf", () => {
  it("is the authority, lower case, without the scheme's default port", () => {
    expect(bearerAudienceOf("https://SB.example.com:443/graphql")).toBe(
      "sb.example.com",
    );
    expect(bearerAudienceOf("http://localhost:4001/graphql")).toBe(
      "localhost:4001",
    );
    expect(bearerAudienceOf("ws://127.0.0.1:80/graphql/subscriptions")).toBe(
      "127.0.0.1",
    );
    expect(bearerAudienceOf("http://[::1]:4001")).toBe("[::1]:4001");
    expect(bearerAudienceOf("Host.Test:8080")).toBe("host.test:8080");
    // A bare authority drops either scheme's default port, as a URL would.
    expect(bearerAudienceOf("sb.example:443")).toBe("sb.example");
    expect(bearerAudienceOf("sb.example:80")).toBe("sb.example");
    expect(bearerAudienceOf("[::1]:4001")).toBe("[::1]:4001");
    // And a trailing dot: `sb.example.` is the host `sb.example` names.
    expect(bearerAudienceOf("sb.example.:443")).toBe("sb.example");
    expect(bearerAudienceOf("https://SB.example.:8443/graphql")).toBe(
      "sb.example:8443",
    );
    expect(bearerAudienceOf("not a url")).toBeUndefined();
    expect(bearerAudienceOf("")).toBeUndefined();
  });
});

describe("a bearer names its host", () => {
  it("carries the marker on every bearer minted", async () => {
    const key = await crypto();
    const verified = await verifyAuthBearerToken(
      await key.getBearerToken("0x1"),
    );
    expect(verified && verified.payload[BEARER_AUDIENCE_CLAIM]).toBe(1);
  });

  it("passes with an aud in the host's set, also as a URL", async () => {
    const key = await crypto();
    expect(
      await verdict(await key.getBearerToken("0x1", { aud: "sb.test:4001" }), [
        "sb.test:4001",
      ]),
    ).toEqual({ ok: true, reasons: [] });
    expect(
      await verdict(
        await key.getBearerToken("0x1", { aud: "http://sb.test:4001/graphql" }),
        ["sb.test:4001"],
      ),
    ).toEqual({ ok: true, reasons: [] });
  });

  it("refuses another host's aud", async () => {
    const key = await crypto();
    expect(
      await verdict(await key.getBearerToken("0x1", { aud: "evil.test" }), [
        "sb.test",
      ]),
    ).toEqual({ ok: false, reasons: ["audience-mismatch"] });
  });

  it("refuses a marked bearer without aud", async () => {
    const key = await crypto();
    expect(await verdict(await key.getBearerToken("0x1"), ["sb.test"])).toEqual(
      { ok: false, reasons: ["audience-missing"] },
    );
  });

  it("takes a 6.3 client's bearer (no marker, no aud) as before", async () => {
    expect(await verdict(await unmarked(), ["sb.test"])).toEqual({
      ok: true,
      reasons: [],
    });
    // An unmarked bearer that names a host is held to it all the same.
    expect(await verdict(await unmarked("evil.test"), ["sb.test"])).toEqual({
      ok: false,
      reasons: ["audience-mismatch"],
    });
  });

  it("takes the loopback names it is given", async () => {
    const key = await crypto();
    const loopback = ["localhost:4001", "127.0.0.1:4001", "[::1]:4001"];
    for (const aud of loopback) {
      expect(
        await verdict(await key.getBearerToken("0x1", { aud }), loopback),
      ).toEqual({ ok: true, reasons: [] });
    }
    expect(
      await verdict(
        await key.getBearerToken("0x1", { aud: "localhost:4002" }),
        loopback,
      ),
    ).toEqual({ ok: false, reasons: ["audience-mismatch"] });
  });

  it("refuses a forged bearer as bad, whatever it names", async () => {
    const key = await crypto();
    const token = await key.getBearerToken("0x1", { aud: "evil.test" });
    expect(await verdict(`${token}x`, ["sb.test"])).toEqual({
      ok: false,
      reasons: ["bad-bearer"],
    });
    expect(await verdict("not-a-jwt", ["sb.test"])).toEqual({
      ok: false,
      reasons: ["bad-bearer"],
    });
  });

  it("verifies as before without an audience set", async () => {
    const key = await crypto();
    // A marked bearer without aud: as a pre-F3g host reads it.
    expect(
      await verifyAuthBearerToken(await key.getBearerToken("0x1")),
    ).not.toBe(false);
    // did-jwt refuses an aud nobody expects.
    expect(
      await verifyAuthBearerToken(
        await key.getBearerToken("0x1", { aud: "sb.test" }),
      ),
    ).toBe(false);
    // A single `audience` keeps did-jwt's meaning: exact, aud optional.
    const registry = "https://registry.test";
    expect(
      await verifyAuthBearerToken(
        await key.getBearerToken("0x1", { aud: registry }),
        { audience: registry },
      ),
    ).not.toBe(false);
    expect(
      await verifyAuthBearerToken(await key.getBearerToken("0x1"), {
        audience: registry,
      }),
    ).not.toBe(false);
  });

  it("mints with createAuthBearerToken's marker, whoever mints", async () => {
    const key = await crypto();
    const token = await createAuthBearerToken(1, "eip155", "0x1", key.issuer, {
      aud: "sb.test",
    });
    const verified = await verifyAuthBearerToken(token, {
      audiences: ["sb.test"],
    });
    expect(verified && verified.payload.phAud).toBe(1);
  });
});

describe("what a client learns of old hosts", () => {
  it("names a host until it answers as a pre-F3g host would", () => {
    const audiences = createBearerAudiences();
    const url = "http://old.test:4001/graphql";
    expect(audiences.audFor(url)).toBe("old.test:4001");
    // An F3g host's refusal names a reason: no retry.
    expect(
      audiences.refused(
        url,
        { status: 401, reason: "audience-mismatch" },
        "old.test:4001",
      ),
    ).toBe(false);
    expect(audiences.refused(url, { status: 403 }, "old.test:4001")).toBe(
      false,
    );
    expect(audiences.audFor(url)).toBe("old.test:4001");
    // A pre-F3g host names none: once more without aud.
    expect(audiences.refused(url, { status: 401 }, "old.test:4001")).toBe(true);
    expect(audiences.audFor(url)).toBe(false);
    expect(audiences.audFor("http://old.test:4001/other")).toBe(false);
    expect(audiences.audFor("http://new.test")).toBe("new.test");
    // Refused again without aud: that is the host's own answer.
    expect(audiences.refused(url, { status: 401 }, false)).toBe(false);
    // Upgraded since: it names it again.
    expect(
      audiences.refused(
        url,
        { status: 401, reason: "audience-missing" },
        false,
      ),
    ).toBe(true);
    expect(audiences.audFor(url)).toBe("old.test:4001");
  });

  it("reads a pre-F3g host's answer: a 401 that names no reason", () => {
    expect(isPreAudienceRefusal({ status: 401 })).toBe(true);
    expect(isPreAudienceRefusal({ status: 401, reason: "bad-bearer" })).toBe(
      false,
    );
    expect(isPreAudienceRefusal({ status: 403 })).toBe(false);
  });
});

/** A bearer's claims, read without verifying it. */
function claimsOf(jwt: string): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

/**
 * How long a bearer just minted lives, in whole seconds from now: did-jwt-vc
 * writes only `exp`. Rounded up, so a bearer minted a moment ago still
 * counts its full lifetime.
 */
function lifetimeOf(claims: Record<string, unknown>): number {
  return Math.ceil(Number(claims.exp) - Date.now() / 1000);
}

/** That a bearer just minted lives `seconds`, give or take the test's own time. */
function expectLifetime(claims: Record<string, unknown>, seconds: number) {
  const lifetime = lifetimeOf(claims);
  expect(lifetime).toBeLessThanOrEqual(seconds);
  expect(lifetime).toBeGreaterThanOrEqual(seconds - 2);
}

describe("the bearer a client mints for a host that reads no aud", () => {
  it("names none, keeps the marker and lives a minute at most, whatever was asked", async () => {
    const key = await crypto();
    for (const expiresIn of [3600, undefined, 0]) {
      const claims = claimsOf(
        await createAuthBearerToken(1, "eip155", "0x1", key.issuer, {
          aud: false,
          ...(expiresIn === undefined ? {} : { expiresIn }),
        }),
      );
      expect(claims.aud).toBeUndefined();
      expect(claims[BEARER_AUDIENCE_CLAIM]).toBe(1);
      expectLifetime(claims, NAMELESS_BEARER_MAX_SECONDS);
    }
    // A shorter one stays as short; a bearer that names its host is as asked.
    const short = claimsOf(
      await createAuthBearerToken(1, "eip155", "0x1", key.issuer, {
        aud: false,
        expiresIn: 10,
      }),
    );
    expectLifetime(short, 10);
    const named = claimsOf(
      await createAuthBearerToken(1, "eip155", "0x1", key.issuer, {
        aud: "sb.example.com",
        expiresIn: 3600,
      }),
    );
    expectLifetime(named, 3600);
  });

  it("is refused by a verifier with an audience set, as the registry's", async () => {
    const key = await crypto();
    const nameless = await createAuthBearerToken(
      1,
      "eip155",
      "0x1",
      key.issuer,
      {
        aud: false,
      },
    );
    // Refused before any credential is looked up: no Renown is asked.
    expect(
      await verifyAuthCredential(nameless, { audiences: ["registry.test"] }),
    ).toBeUndefined();
    const reasons: BearerRefusal[] = [];
    await verifyAuthBearerToken(nameless, {
      audiences: ["registry.test"],
      onRefused: (reason) => reasons.push(reason),
    });
    expect(reasons).toEqual(["audience-missing"]);
  });

  it("says when it ends, so that a client that keeps it renews it in time", async () => {
    const key = await crypto();
    const before = Date.now();
    const nameless = await createAuthBearerToken(
      1,
      "eip155",
      "0x1",
      key.issuer,
      { aud: false, expiresIn: 3600 },
    );
    const ends = bearerExpiresAt(nameless);
    expect(ends).toBeDefined();
    expect(ends!).toBeGreaterThan(before);
    expect(ends!).toBeLessThanOrEqual(
      Date.now() + NAMELESS_BEARER_MAX_SECONDS * 1000 + 1000,
    );
    expect(bearerExpiresAt("not-a-jwt")).toBeUndefined();
    expect(bearerExpiresAt("a.b.c")).toBeUndefined();
    // A JWT that names no end.
    const endless = `e30.${btoa(JSON.stringify({ sub: "x" }))}.sig`;
    expect(bearerExpiresAt(endless)).toBeUndefined();
  });
});
