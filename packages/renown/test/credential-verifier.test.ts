import {
  credentialRecordFile,
  credentialWithdrawalFile,
  readCredentialRecord,
  readCredentialRecordCheck,
  readCredentialRecordLastChecked,
  readCredentialRecordLastUsed,
  readCredentialWithdrawal,
  writeCredentialRecord,
  withdrawCredentialRecords,
} from "@powerhousedao/shared/clis/credential-records";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { carriedCredentialOf } from "../src/carried-credential.js";
import {
  CREDENTIAL_ROUTES,
  recoverCredentialRecordRequestSigner,
  signCredentialRecordRequest,
  type CredentialRecordRequest,
} from "../src/credential-enrolment.js";
import {
  checkCredentialFor,
  createCredentialVerifier,
  type CredentialClaim,
  type CredentialVerifier,
} from "../src/credential-verifier.js";
import {
  buildAndSignCredential,
  verifyCredentialSignature,
  type SignCredentialTypedData,
} from "../src/credential.js";
import { MemoryKeyStorage, RenownCryptoBuilder } from "../src/crypto/index.js";
import { resolveActiveIdentity } from "../src/identity.js";
import type { PowerhouseVerifiableCredential } from "../src/types.js";
import { verifyAuthBearerToken } from "../src/utils.js";

// Well-known Anvil dev keys; never used for anything real.
const person = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
);
const stranger = privateKeyToAccount(
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
);
const signAs =
  (account: typeof person): SignCredentialTypedData =>
  (args) =>
    account.signTypedData(args as Parameters<typeof account.signTypedData>[0]);

const SESSION = "did:key:zDnaeSessionKey";

const claim = (over: Partial<CredentialClaim> = {}): CredentialClaim => ({
  address: person.address,
  chainId: 1,
  networkId: "eip155",
  sessionDid: SESSION,
  ...over,
});

const issue = (
  o: { session?: string; days?: number; account?: typeof person } = {},
): Promise<PowerhouseVerifiableCredential> =>
  buildAndSignCredential({
    signTypedData: signAs(o.account ?? person),
    address: (o.account ?? person).address,
    chainId: 1,
    app: "agent X",
    appId: o.session ?? SESSION,
    expiresInDays: o.days ?? 30,
  });

// A fresh Response per call: a body is read once.
const reply = (status: number, body: unknown) => () =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

let dataDir: string;
let fetchSpy: MockInstance<typeof fetch>;
const verifiers: CredentialVerifier[] = [];
const verifier = (
  o: Partial<Parameters<typeof createCredentialVerifier>[0]> = {},
) => {
  const v = createCredentialVerifier({ dataDir, timeoutMs: 500, ...o });
  verifiers.push(v);
  return v;
};

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "renown-verifier-"));
  fetchSpy = vi.spyOn(globalThis, "fetch");
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
});
afterEach(() => {
  for (const v of verifiers.splice(0)) v.close();
  fetchSpy.mockRestore();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("createCredentialVerifier: records", () => {
  it("accepts a record without asking Renown, with its label", async () => {
    writeCredentialRecord({
      dataDir,
      credential: await issue(),
      source: "cli",
    });
    expect(await verifier().check(claim())).toMatchObject({
      ok: true,
      via: "record",
      label: "agent X",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses a removed record at the next check, and keeps the withdrawal", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
    });
    const v = verifier({ watch: false });
    expect((await v.check(claim())).ok).toBe(true);

    fs.rmSync(credentialRecordFile(dataDir, id));
    expect(await v.check(claim(), credential)).toEqual({
      ok: false,
      reason: "withdrawn-here",
    });
    expect(readCredentialWithdrawal({ dataDir, id })).toMatchObject({
      by: "host",
      credentialId: credential.id,
    });

    // A restart while Renown cannot be reached: the signature alone is not enough.
    expect(await verifier().check(claim(), credential)).toEqual({
      ok: false,
      reason: "withdrawn-here",
    });
  });

  it("hears a removed record without a request, so open sockets can close", async () => {
    const { id } = writeCredentialRecord({
      dataDir,
      credential: await issue(),
      source: "cli",
    });
    const v = verifier();
    expect((await v.check(claim())).ok).toBe(true);
    const heard = new Promise<CredentialClaim>((resolve) =>
      v.onWithdrawn(resolve),
    );
    fs.rmSync(credentialRecordFile(dataDir, id));
    expect((await heard).sessionDid).toBe(SESSION);
    await vi.waitFor(() =>
      expect(fs.existsSync(credentialWithdrawalFile(dataDir, id))).toBe(true),
    );
  });

  it.each(["silent", "unavailable"])(
    "reports one removal when the record watcher is %s",
    async (kind) => {
      const { id } = writeCredentialRecord({
        dataDir,
        credential: await issue(),
        source: "cli",
      });
      const v = verifier();
      const notify = vi.fn();
      v.onWithdrawn(notify);
      const nativeWatch = fs.watch;
      const watch = vi.spyOn(fs, "watch");
      if (kind === "silent") watch.mockReturnValueOnce(nativeWatch(dataDir));
      else
        watch.mockImplementationOnce(() => {
          throw new Error("Watch unavailable");
        });
      vi.useFakeTimers({
        toFake: ["setTimeout", "setInterval", "clearInterval"],
      });
      try {
        expect((await v.check(claim())).ok).toBe(true);
        expect(watch).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1000);
        expect(notify).not.toHaveBeenCalled();
        fs.rmSync(credentialRecordFile(dataDir, id));
        await vi.advanceTimersByTimeAsync(3000);
        expect(notify).toHaveBeenCalledExactlyOnceWith(claim());
        expect(readCredentialWithdrawal({ dataDir, id })).toMatchObject({
          by: "host",
        });
        v.close();
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        v.close();
        watch.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  it.each(["replace", "evict", "close"])(
    "does not withdraw a record after %s during a reported gap",
    async (action) => {
      const { id } = writeCredentialRecord({
        dataDir,
        credential: await issue(),
        source: "cli",
      });
      const file = credentialRecordFile(dataDir, id);
      const v = verifier();
      const notify = vi.fn();
      v.onWithdrawn(notify);
      const silent = fs.watch(dataDir);
      const watch = vi.spyOn(fs, "watch").mockReturnValueOnce(silent);
      vi.useFakeTimers({
        toFake: ["setTimeout", "setInterval", "clearInterval"],
      });
      try {
        expect((await v.check(claim())).ok).toBe(true);
        fs.renameSync(file, file + ".tmp");
        await vi.advanceTimersByTimeAsync(1000);
        if (action === "replace") fs.renameSync(file + ".tmp", file);
        if (action === "evict") v.forgetRecord(claim());
        if (action === "close") v.close();
        await vi.advanceTimersByTimeAsync(2000);
        expect(notify).not.toHaveBeenCalled();
        expect(fs.existsSync(credentialWithdrawalFile(dataDir, id))).toBe(
          false,
        );
      } finally {
        v.close();
        watch.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  it("notes a record's last use beside it, at most hourly", async () => {
    const { id } = writeCredentialRecord({
      dataDir,
      credential: await issue(),
      source: "enrolled",
    });
    let clock = Date.now();
    const v = verifier({ watch: false, now: () => clock });
    expect((await v.check(claim())).ok).toBe(true);
    const first = new Date(clock).toISOString();
    expect(readCredentialRecordLastUsed({ dataDir, id })).toBe(first);
    clock += 30 * 60_000;
    expect((await v.check(claim())).ok).toBe(true);
    expect(readCredentialRecordLastUsed({ dataDir, id })).toBe(first);
    clock += 31 * 60_000;
    expect((await v.check(claim())).ok).toBe(true);
    expect(readCredentialRecordLastUsed({ dataDir, id })).toBe(
      new Date(clock).toISOString(),
    );
  });

  it("forgets an evicted record: its removal is no withdrawal", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "enrolled",
    });
    const v = verifier({ watch: false });
    expect((await v.check(claim())).ok).toBe(true);
    v.forgetRecord(claim());
    fs.rmSync(credentialRecordFile(dataDir, id));
    // Checked as a credential with no record: Renown is out of reach here.
    expect(await v.check(claim(), credential)).toMatchObject({
      ok: true,
      via: "signature",
    });
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
  });

  it("keeps no record evicted while a request checked it, so the session enrols again", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "enrolled",
    });
    // A host just restarted: nothing seen yet. The eviction lands while the
    // request awaits the record's proof check (`now` is read just before it).
    let evict: (() => void) | undefined;
    const v = verifier({
      now: () => {
        const run = evict;
        evict = undefined;
        run?.();
        return Date.now();
      },
    });
    evict = () => {
      v.forgetRecord(claim());
      fs.rmSync(credentialRecordFile(dataDir, id));
    };
    const during = await v.check(claim());
    expect(evict).toBeUndefined();
    expect(during).not.toMatchObject({ reason: "withdrawn-here" });
    // Its next request is one with no record (Renown is out of reach here),
    // never a withdrawal by hand.
    expect(await v.check(claim(), credential)).toMatchObject({
      ok: true,
      via: "signature",
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();

    // The evicted session enrols again, and its record is accepted.
    writeCredentialRecord({ dataDir, credential, source: "enrolled" });
    expect(await v.check(claim())).toMatchObject({ ok: true, via: "record" });
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
  });

  it("reads a rewritten record again", async () => {
    writeCredentialRecord({
      dataDir,
      credential: await issue({ days: 1 }),
      source: "cli",
    });
    const v = verifier({ watch: false });
    const first = await v.check(claim());
    const renewed = await issue({ days: 30 });
    writeCredentialRecord({ dataDir, credential: renewed, source: "cli" });
    const second = await v.check(claim());
    expect(second).toMatchObject({ ok: true, credentialId: renewed.id });
    expect(first.ok && first.credentialId).not.toBe(renewed.id);
  });

  it("accepts a credential issued after a withdrawal", async () => {
    const { id } = writeCredentialRecord({
      dataDir,
      credential: await issue(),
      source: "cli",
    });
    withdrawCredentialRecords({
      dataDir,
      ids: [id],
      by: "command",
      now: new Date(Date.now() - 1000),
    });
    const v = verifier({ watch: false });
    expect((await v.check(claim())).ok).toBe(false);
    writeCredentialRecord({
      dataDir,
      credential: await issue(),
      source: "cli",
    });
    expect(await v.check(claim())).toMatchObject({ ok: true, via: "record" });
  });

  it("refuses a forged and an expired record", async () => {
    const forged = await issue({ account: stranger });
    writeCredentialRecord({
      dataDir,
      credential: {
        ...forged,
        issuer: {
          id: `did:pkh:eip155:1:${person.address.toLowerCase()}`,
          ethereumAddress: person.address,
        },
      },
      source: "cli",
    });
    expect(await verifier({ watch: false }).check(claim())).toEqual({
      ok: false,
      reason: "bad-credential",
    });

    const expired = await issue({ session: "did:key:zOld", days: -1 });
    writeCredentialRecord({ dataDir, credential: expired, source: "cli" });
    expect(
      await verifier({ watch: false }).check(
        claim({ sessionDid: "did:key:zOld" }),
      ),
    ).toEqual({ ok: false, reason: "expired" });
  });

  it("accepts a pseudonym's labelled credential from its record", async () => {
    const identity = await resolveActiveIdentity({
      dataDir,
      interactive: false,
      create: true,
      env: { PH_IDENTITY_HOME: path.join(dataDir, "home") },
    });
    const credential = await identity!.issueSessionCredential!(SESSION, {
      label: "vetra agent",
      expiresInDays: 30,
    });
    writeCredentialRecord({ dataDir, credential, source: "cli" });
    expect(
      await verifier().check(claim({ address: identity!.address }), credential),
    ).toMatchObject({ ok: true, via: "record", label: "vetra agent" });
  });
});

describe("createCredentialVerifier: the carried credential", () => {
  it("refuses one for another key, address or chain", async () => {
    const credential = await issue();
    const v = verifier();
    for (const other of [
      claim({ sessionDid: "did:key:zOther" }),
      claim({ address: stranger.address }),
      claim({ chainId: 137 }),
      claim({ networkId: "other" }),
    ]) {
      expect(await v.check(other, credential)).toEqual({
        ok: false,
        reason: "bad-credential",
      });
    }
    expect(await checkCredentialFor(credential, claim())).toBe("ok");
  });

  it("rides in the bearer and comes back whole", async () => {
    const credential = await issue();
    const crypto = await new RenownCryptoBuilder()
      .withKeyPairStorage(new MemoryKeyStorage())
      .build();
    const token = await crypto.getBearerToken(person.address, {
      expiresIn: 60,
      credential,
    });
    const verified = await verifyAuthBearerToken(token);
    expect(verified).not.toBe(false);
    const carried = carriedCredentialOf(
      verified as { payload: Record<string, unknown> },
    );
    expect(carried).toEqual(credential);
    expect(await verifyCredentialSignature(carried!)).toBe(true);
    expect(token.length).toBeLessThan(4_000);
  });

  it("is left out when it has no proof to check", async () => {
    const { proof: _proof, ...bare } = await issue();
    const crypto = await new RenownCryptoBuilder()
      .withKeyPairStorage(new MemoryKeyStorage())
      .build();
    const token = await crypto.getBearerToken(person.address, {
      credential: bare as PowerhouseVerifiableCredential,
    });
    const verified = await verifyAuthBearerToken(token);
    expect(
      carriedCredentialOf(verified as { payload: Record<string, unknown> }),
    ).toBeUndefined();
  });
});

describe("createCredentialVerifier: Renown", () => {
  it("accepts what Renown registers, asks once per TTL and keeps the answer", async () => {
    const credential = await issue();
    fetchSpy.mockImplementation(reply(200, { credential }));
    const v = verifier();
    expect(await v.check(claim())).toMatchObject({ ok: true, via: "renown" });
    expect(await v.check(claim())).toMatchObject({ ok: true, via: "renown" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const kept = JSON.parse(
      fs.readFileSync(path.join(dataDir, ".ph", ".credentials.json"), "utf8"),
    ) as Record<string, PowerhouseVerifiableCredential>;
    expect(Object.values(kept).map((c) => c.id)).toEqual([credential.id]);
  });

  it("refuses what Renown does not hold, carried or not", async () => {
    fetchSpy.mockImplementation(reply(404, { error: "not found" }));
    const v = verifier();
    expect(await v.check(claim(), await issue())).toEqual({
      ok: false,
      reason: "not-registered",
    });
    expect(await v.check(claim())).toEqual({
      ok: false,
      reason: "not-registered",
    });
  });

  it("tells a credential never held from one withdrawn, over the switchboard", async () => {
    const rows: unknown[] = [];
    const v = verifier({
      inProcessRenown: () =>
        Promise.resolve(() => Promise.resolve({ renownCredentials: rows })),
    });
    expect(await v.check(claim())).toEqual({
      ok: false,
      reason: "not-registered",
    });
  });

  it("answers within its timeout when the switchboard hangs", async () => {
    fetchSpy.mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          ),
        ),
    );
    const v = verifier({
      switchboardUrl: "https://renown.test/graphql",
      timeoutMs: 200,
    });
    const started = Date.now();
    expect(await v.check(claim())).toEqual({
      ok: false,
      reason: "unverifiable",
    });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("asks an unreachable Renown once a minute for a credential with no record", async () => {
    const credential = await issue();
    fetchSpy.mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          ),
        ),
    );
    let clock = Date.now();
    const v = verifier({ timeoutMs: 200, now: () => clock });
    for (let i = 0; i < 3; i++) {
      const started = Date.now();
      expect(await v.check(claim(), credential)).toMatchObject({
        ok: true,
        via: "signature",
      });
      // Only the first check waits Renown's timeout.
      if (i > 0) expect(Date.now() - started).toBeLessThan(150);
    }
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    // A minute on, Renown is back and asked again.
    clock += 61_000;
    fetchSpy.mockImplementation(reply(404, { error: "not found" }));
    expect(await v.check(claim(), credential)).toEqual({
      ok: false,
      reason: "not-registered",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("asks again at once after forget, outage or not", async () => {
    const credential = await issue();
    const v = verifier();
    expect((await v.check(claim(), credential)).ok).toBe(true);
    expect((await v.check(claim(), credential)).ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    v.forget(person.address);
    fetchSpy.mockImplementation(reply(200, { credential }));
    expect(await v.check(claim(), credential)).toMatchObject({
      ok: true,
      via: "renown",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("asks again at once after forget while Renown is still out of reach", async () => {
    const credential = await issue();
    const v = verifier();
    // Renown is down (every fetch fails): the signature, and the mark.
    expect(await v.check(claim(), credential)).toMatchObject({
      ok: true,
      via: "signature",
    });
    expect((await v.check(claim(), credential)).ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    // Forgotten: the next check asks again, though Renown is still down.
    v.forget(person.address);
    expect(await v.check(claim(), credential)).toMatchObject({
      ok: true,
      via: "signature",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    // Marked again by that miss: no ask within the minute.
    expect((await v.check(claim(), credential)).ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("keeps Renown's last answer while it cannot be reached, across a restart", async () => {
    const credential = await issue();
    fetchSpy.mockImplementation(reply(200, { credential }));
    expect((await verifier({ answerTtlMs: 0 }).check(claim())).ok).toBe(true);

    fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
    expect(
      await verifier({ refuseUnseenOffline: true }).check(claim()),
    ).toMatchObject({
      ok: true,
      via: "last-answer",
    });
  });

  it("keeps a refusal while Renown cannot be reached", async () => {
    const credential = await issue();
    fetchSpy.mockImplementation(reply(404, { error: "not found" }));
    const v = verifier({ answerTtlMs: 0 });
    expect((await v.check(claim(), credential)).ok).toBe(false);
    fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
    expect(await v.check(claim(), credential)).toEqual({
      ok: false,
      reason: "not-registered",
    });
  });

  it("accepts an unseen credential on its signature offline, unless told not to", async () => {
    const credential = await issue();
    expect(await verifier().check(claim(), credential)).toMatchObject({
      ok: true,
      via: "signature",
      label: "agent X",
    });
    expect(
      await verifier({ refuseUnseenOffline: true }).check(claim(), credential),
    ).toEqual({ ok: false, reason: "unverifiable" });
    expect(await verifier().check(claim())).toEqual({
      ok: false,
      reason: "unverifiable",
    });
  });

  it("refuses an expired credential, even as Renown's last answer", async () => {
    const credential = await issue({ days: -1 });
    expect(await verifier().check(claim(), credential)).toEqual({
      ok: false,
      reason: "expired",
    });
    fs.mkdirSync(path.join(dataDir, ".ph"), { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, ".ph", ".credentials.json"),
      JSON.stringify({
        [`${person.address.toLowerCase()}|1|${SESSION}`]: credential,
      }),
    );
    expect(await verifier().check(claim())).toEqual({
      ok: false,
      reason: "expired",
    });
  });
});

describe("createCredentialVerifier: a recorded credential Renown signed", () => {
  it("is refused, and withdrawn here, once Renown has not served it for a minute", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "host-session",
    });
    fetchSpy.mockImplementation(reply(200, { credential }));
    let clock = Date.now();
    const v = verifier({ answerTtlMs: 0, watch: false, now: () => clock });
    const heard: string[] = [];
    v.onWithdrawn((c) => heard.push(c.sessionDid));
    expect(await v.check(claim(), undefined, { atRenown: true })).toMatchObject(
      { ok: true, via: "record" },
    );
    // Withdrawn at Renown: REST serves active credentials only. One answer
    // saying so is not enough: the credential holds until a second one, a
    // minute or more after the first.
    fetchSpy.mockImplementation(reply(404, {}));
    for (const later of [0, 30_000, 29_000]) {
      clock += later;
      expect(
        await v.check(claim(), undefined, { atRenown: true }),
      ).toMatchObject({ ok: true, via: "record" });
    }
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
    expect(heard).toEqual([]);
    clock += 1_000;
    expect(await v.check(claim(), undefined, { atRenown: true })).toEqual({
      ok: false,
      reason: "withdrawn-at-renown",
    });
    expect(readCredentialWithdrawal({ dataDir, id })?.by).toBe("renown");
    expect(fs.existsSync(credentialRecordFile(dataDir, id))).toBe(false);
    expect(heard).toEqual([SESSION]);
    // From now on, and without Renown, it is withdrawn here, by Renown's word.
    fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
    expect(await v.check(claim())).toEqual({
      ok: false,
      reason: "withdrawn-at-renown",
    });
  });

  it("asks Renown once per TTL, and keeps the record's answer while Renown cannot be reached", async () => {
    const credential = await issue();
    writeCredentialRecord({ dataDir, credential, source: "host-session" });
    fetchSpy.mockImplementation(reply(200, { credential }));
    const v = verifier();
    for (let i = 0; i < 3; i++) {
      expect((await v.check(claim(), undefined, { atRenown: true })).ok).toBe(
        true,
      );
    }
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
    expect(
      await verifier().check(claim(), undefined, { atRenown: true }),
    ).toMatchObject({ ok: true, via: "record" });
  });

  it("writes no tombstone for one empty answer: served again, the miss is forgotten", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "host-session",
    });
    let clock = Date.now();
    const v = verifier({ answerTtlMs: 0, watch: false, now: () => clock });
    const check = () => v.check(claim(), undefined, { atRenown: true });
    fetchSpy.mockImplementation(reply(200, { credential: null }));
    expect((await check()).ok).toBe(true);
    clock += 61_000;
    fetchSpy.mockImplementation(reply(200, { credential }));
    expect((await check()).ok).toBe(true);
    clock += 61_000;
    fetchSpy.mockImplementation(reply(200, { credential: null }));
    expect((await check()).ok).toBe(true);
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
    expect(fs.existsSync(credentialRecordFile(dataDir, id))).toBe(true);
  });

  it("asks an unreachable Renown once a minute, keeping the record's answer", async () => {
    const credential = await issue();
    writeCredentialRecord({ dataDir, credential, source: "host-session" });
    let clock = Date.now();
    const v = verifier({ answerTtlMs: 0, watch: false, now: () => clock });
    const check = () => v.check(claim(), undefined, { atRenown: true });
    for (let i = 0; i < 3; i++) {
      expect(await check()).toMatchObject({ ok: true, via: "record" });
    }
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    clock += 61_000;
    expect((await check()).ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("counts a miss heard before an outage toward the second one", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "host-session",
    });
    let clock = Date.now();
    const v = verifier({ answerTtlMs: 0, watch: false, now: () => clock });
    const check = () => v.check(claim(), undefined, { atRenown: true });
    fetchSpy.mockImplementation(reply(404, {}));
    expect((await check()).ok).toBe(true);
    clock += 10_000;
    fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
    expect((await check()).ok).toBe(true);
    clock += 61_000;
    fetchSpy.mockImplementation(reply(404, {}));
    expect(await check()).toEqual({
      ok: false,
      reason: "withdrawn-at-renown",
    });
    expect(readCredentialWithdrawal({ dataDir, id })?.by).toBe("renown");
  });

  it("is the record's alone without `atRenown`: a pseudonym's is never asked", async () => {
    writeCredentialRecord({
      dataDir,
      credential: await issue(),
      source: "host-session",
    });
    fetchSpy.mockImplementation(reply(404, {}));
    expect((await verifier().check(claim())).ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("createCredentialVerifier: the refresh of records", () => {
  const OWN = "https://own.test";
  const ISSUER = "https://issuer.test";
  const LEGACY = "https://www.renown.id";

  // A signed credential as the `renownCredentials` read model serves it.
  const rowOf = (c: PowerhouseVerifiableCredential, revoked = false) => ({
    documentId: `doc-${c.id}`,
    credentialId: c.id,
    context: c["@context"],
    type: c.type,
    issuerId: c.issuer.id,
    issuerEthereumAddress: c.issuer.ethereumAddress,
    issuanceDate: c.issuanceDate,
    expirationDate: c.expirationDate,
    credentialSubjectId: c.credentialSubject.id,
    credentialSubjectApp: c.credentialSubject.app,
    credentialStatusId: null,
    credentialStatusType: null,
    credentialSchemaId: c.credentialSchema.id,
    credentialSchemaType: c.credentialSchema.type,
    proofVerificationMethod: c.proof.verificationMethod,
    proofEthereumAddress: c.proof.ethereumAddress,
    proofCreated: c.proof.created,
    proofPurpose: c.proof.proofPurpose,
    proofType: c.proof.type,
    proofValue: c.proof.proofValue,
    proofEip712Domain: JSON.stringify(c.proof.eip712.domain),
    proofEip712PrimaryType: c.proof.eip712.primaryType,
    revoked,
  });

  type Renown =
    | { rows: ReturnType<typeof rowOf>[] }
    | { restOnly: true }
    | { down: true }
    | { hangs: true };

  // Renowns by origin, over fetch: discovery, then the read model (or none).
  const renowns = (byOrigin: Record<string, Renown>) => {
    const asked: string[] = [];
    fetchSpy.mockImplementation((input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      asked.push(url.href);
      const renown = byOrigin[url.origin] as Renown | undefined;
      if (!renown || "down" in renown) {
        return Promise.reject(new TypeError("fetch failed"));
      }
      if ("hangs" in renown) return new Promise<Response>(() => {});
      if (url.pathname === "/api/switchboard") {
        return Promise.resolve(
          "restOnly" in renown
            ? new Response("not found", { status: 404 })
            : Response.json({ endpoint: `${url.origin}/graphql` }),
        );
      }
      if (url.pathname === "/graphql" && "rows" in renown) {
        const { variables } = JSON.parse(init?.body as string) as {
          variables: { input: { includeRevoked?: boolean } };
        };
        const rows = variables.input.includeRevoked
          ? renown.rows
          : renown.rows.filter((row) => !row.revoked);
        return Promise.resolve(
          Response.json({ data: { renownCredentials: rows } }),
        );
      }
      // REST: whatever it says is no evidence; the refresh never asks it.
      return Promise.resolve(Response.json({ credential: null }));
    });
    return asked;
  };

  it("withdraws a record its Renown's read model revoked; the door refuses it from the next request", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
      renownUrl: ISSUER,
    });
    const asked = renowns({
      [ISSUER]: { rows: [rowOf(credential, true)] },
      [OWN]: { rows: [rowOf(credential)] },
    });
    const v = verifier({ renownUrl: OWN, watch: false });
    const heard: string[] = [];
    v.onWithdrawn((c) => heard.push(c.sessionDid));
    expect(await v.check(claim())).toMatchObject({ ok: true, via: "record" });

    const outcome = await v.refresh();
    expect(outcome).toMatchObject({ asked: 1, held: 0, absent: 0 });
    expect(outcome.withdrawn).toEqual([
      {
        id,
        address: person.address.toLowerCase(),
        label: "agent X",
        renownUrl: ISSUER,
      },
    ]);
    expect(readCredentialWithdrawal({ dataDir, id })?.by).toBe("renown");
    expect(fs.existsSync(credentialRecordFile(dataDir, id))).toBe(false);
    expect(heard).toEqual([SESSION]);
    // Its Renown alone was asked, through its read model.
    expect(asked.every((url) => url.startsWith(ISSUER))).toBe(true);
    expect(asked.some((url) => url.includes("/api/auth/credential"))).toBe(
      false,
    );
    // The door, with Renown out of reach: withdrawn, by Renown's word.
    fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
    expect(await v.check(claim(), credential)).toEqual({
      ok: false,
      reason: "withdrawn-at-renown",
    });
  });

  it("takes the read model's word about the record's own credential alone, by its id", async () => {
    // Two credentials of one session key: the record holds the second.
    const first = await issue();
    const second = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential: second,
      source: "cli",
      renownUrl: ISSUER,
    });
    // The first revoked, the second active: held, in one query.
    let asked = renowns({
      [ISSUER]: { rows: [rowOf(first, true), rowOf(second)] },
    });
    let clock = Date.now();
    const v = verifier({ renownUrl: OWN, watch: false, now: () => clock });
    expect(await v.refresh()).toMatchObject({ asked: 1, held: 1 });
    expect(asked.filter((url) => url.endsWith("/graphql"))).toHaveLength(1);
    // The first revoked, the second not listed at all (not indexed yet, a
    // rebuild): no word about the record, so absent, and the record kept.
    asked = renowns({ [ISSUER]: { rows: [rowOf(first, true)] } });
    clock += 61_000;
    expect(await v.refresh()).toMatchObject({
      asked: 1,
      held: 0,
      absent: 1,
      withdrawn: [],
    });
    expect(asked.filter((url) => url.endsWith("/graphql"))).toHaveLength(1);
    expect(fs.existsSync(credentialRecordFile(dataDir, id))).toBe(true);
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
    expect(readCredentialRecordCheck({ dataDir, id })?.absent).toBe(1);
    expect(await v.check(claim(), second)).toMatchObject({
      ok: true,
      via: "record",
    });
    // The second's own row revoked, a newer credential of the key active:
    // withdrawn, whatever the newer one says.
    const third = await issue();
    renowns({
      [ISSUER]: {
        rows: [rowOf(first, true), rowOf(second, true), rowOf(third)],
      },
    });
    clock += 61_000;
    const outcome = await v.refresh();
    expect(outcome.withdrawn.map((w) => w.id)).toEqual([id]);
    expect(readCredentialWithdrawal({ dataDir, id })?.by).toBe("renown");
    expect(await v.check(claim(), second)).toEqual({
      ok: false,
      reason: "withdrawn-at-renown",
    });
  });

  it("reads an expired credential of the same key as no word about the record's", async () => {
    // The key's earlier credential ran out, never revoked; the record holds
    // a later one the read model does not list.
    const old = await issue({ days: -1 });
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
      renownUrl: ISSUER,
    });
    renowns({ [ISSUER]: { rows: [rowOf(old)] } });
    const v = verifier({ renownUrl: OWN, watch: false });
    expect(await v.refresh()).toMatchObject({
      asked: 1,
      held: 0,
      absent: 1,
      withdrawn: [],
    });
    expect(fs.existsSync(credentialRecordFile(dataDir, id))).toBe(true);
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
    // Absent, for the back-off's count.
    expect(readCredentialRecordCheck({ dataDir, id })?.absent).toBe(1);
    expect(await v.check(claim())).toMatchObject({ ok: true, via: "record" });
  });

  it("leaves a record replaced while Renown was asked about its old credential", async () => {
    const old = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential: old,
      source: "cli",
      renownUrl: ISSUER,
    });
    const fresh = await issue();
    renowns({ [ISSUER]: { rows: [rowOf(old, true), rowOf(fresh)] } });
    // By the time the read model has answered, a new login replaced the record.
    const answering = fetchSpy.getMockImplementation()!;
    fetchSpy.mockImplementation(async (input, init) => {
      const response = await answering(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith("/graphql")) {
        writeCredentialRecord({
          dataDir,
          credential: fresh,
          source: "cli",
          renownUrl: ISSUER,
        });
      }
      return response;
    });
    const debug: string[] = [];
    const v = verifier({
      renownUrl: OWN,
      watch: false,
      onDebug: (message) => debug.push(message),
    });
    expect(await v.refresh()).toEqual({
      asked: 1,
      held: 0,
      withdrawn: [],
      absent: 0,
      unanswered: 0,
    });
    expect(readCredentialRecord({ dataDir, id })?.credential.id).toBe(fresh.id);
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
    expect(debug).toHaveLength(1);
    expect(debug[0]).toContain("replaced");
    expect(debug[0]).toContain(old.id);
    // The record there now is asked about in its own turn, next pass: held.
    expect(await v.refresh()).toMatchObject({ asked: 1, held: 1 });
    expect(await v.check(claim(), fresh)).toMatchObject({
      ok: true,
      via: "record",
    });
  });

  it("notes when its Renown last held a record, and asks again after the interval", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
      renownUrl: ISSUER,
    });
    renowns({ [ISSUER]: { rows: [rowOf(credential)] } });
    let clock = Date.now();
    const v = verifier({ renownUrl: OWN, watch: false, now: () => clock });
    expect(await v.refresh()).toMatchObject({ asked: 1, held: 1 });
    expect(readCredentialRecordLastChecked({ dataDir, id })).toBe(
      new Date(clock).toISOString(),
    );
    const calls = fetchSpy.mock.calls.length;
    // Within the interval it is not asked again; a minute on, it is.
    clock += 30_000;
    expect(await v.refresh()).toMatchObject({ asked: 0 });
    expect(fetchSpy.mock.calls.length).toBe(calls);
    clock += 31_000;
    expect(await v.refresh()).toMatchObject({ asked: 1, held: 1 });
    expect(readCredentialRecordLastChecked({ dataDir, id })).toBe(
      new Date(clock).toISOString(),
    );
    expect(fs.existsSync(credentialRecordFile(dataDir, id))).toBe(true);
    // The note seeds the order after a restart: not due yet.
    expect(
      await verifier({
        renownUrl: OWN,
        watch: false,
        now: () => clock,
      }).refresh(),
    ).toMatchObject({ asked: 0 });
  });

  it("leaves a record as it is while its Renown cannot be reached, and the door admits it", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
      renownUrl: ISSUER,
    });
    renowns({ [ISSUER]: { down: true } });
    const v = verifier({ renownUrl: OWN, watch: false });
    expect(await v.refresh()).toMatchObject({ asked: 1, unanswered: 1 });
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
    expect(readCredentialRecordLastChecked({ dataDir, id })).toBeUndefined();
    expect(fs.existsSync(credentialRecordFile(dataDir, id))).toBe(true);
    expect(await v.check(claim())).toMatchObject({ ok: true, via: "record" });
  });

  it("takes no evidence from a Renown without a read model", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
      renownUrl: ISSUER,
    });
    const asked = renowns({ [ISSUER]: { restOnly: true } });
    const v = verifier({ renownUrl: OWN, watch: false });
    expect(await v.refresh()).toMatchObject({ asked: 1, unanswered: 1 });
    expect(asked.some((url) => url.includes("/api/auth/credential"))).toBe(
      false,
    );
    expect(readCredentialWithdrawal({ dataDir, id })).toBeUndefined();
    expect(await v.check(claim())).toMatchObject({ ok: true, via: "record" });
  });

  it("never delays a request: the door answers from the record while the refresh hangs", async () => {
    const credential = await issue();
    writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
      renownUrl: ISSUER,
    });
    renowns({ [ISSUER]: { hangs: true } });
    const v = verifier({ renownUrl: OWN, watch: false, timeoutMs: 2_000 });
    const pending = v.refresh();
    // A second call joins the pass under way rather than starting another.
    expect(v.refresh()).toBe(pending);
    const started = Date.now();
    expect(await v.check(claim(), credential)).toMatchObject({
      ok: true,
      via: "record",
    });
    expect(Date.now() - started).toBeLessThan(500);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("asks a record naming no Renown at the host's own and the legacy one, the longest unasked first, at most `limit` a pass", async () => {
    const first = await issue({ session: "did:key:zFirst" });
    const second = await issue({ session: "did:key:zSecond" });
    // Logins from before their Renown was recorded: `cli`, naming none.
    const a = writeCredentialRecord({
      dataDir,
      credential: first,
      source: "cli",
      now: new Date("2026-12-01T00:00:00.000Z"),
    });
    const b = writeCredentialRecord({
      dataDir,
      credential: second,
      source: "cli",
      now: new Date("2026-12-02T00:00:00.000Z"),
    });
    // The host's own Renown never held either; the legacy one revoked the second.
    const asked = renowns({
      [OWN]: { rows: [] },
      [LEGACY]: { rows: [rowOf(second, true)] },
    });
    const v = verifier({ renownUrl: OWN, watch: false });
    expect(await v.refresh({ limit: 1 })).toMatchObject({
      asked: 1,
      absent: 1,
      withdrawn: [],
    });
    expect(asked.some((url) => url.startsWith(OWN))).toBe(true);
    expect(asked.some((url) => url.startsWith(LEGACY))).toBe(true);
    const outcome = await v.refresh({ limit: 1 });
    expect(outcome.withdrawn.map((w) => w.id)).toEqual([b.id]);
    expect(outcome.withdrawn[0]?.renownUrl).toBe(LEGACY);
    expect(fs.existsSync(credentialRecordFile(dataDir, a.id))).toBe(true);
    // Both asked within the interval: nothing is due.
    expect(await v.refresh({ limit: 1 })).toMatchObject({ asked: 0 });
  });

  it("asks no Renown about a record no Renown can hold", async () => {
    const record = async (
      session: string,
      o: Partial<Parameters<typeof writeCredentialRecord>[0]>,
    ) =>
      writeCredentialRecord({
        dataDir,
        credential: await issue({ session }),
        source: "cli",
        ...o,
      });
    // A pseudonym's own, so marked; a page's; the desktop's; an enrolled
    // one; a host session's naming no Renown.
    await record("did:key:zPseudonym", { renownHeld: false });
    await record("did:key:zPage", { source: "browser" });
    await record("did:key:zDesktop", { source: "desktop" });
    await record("did:key:zEnrolled", { source: "enrolled" });
    await record("did:key:zSession", { source: "host-session" });
    // A real pseudonym's session credential, written as openSession does.
    const identity = await resolveActiveIdentity({
      dataDir,
      interactive: false,
      create: true,
      env: { PH_IDENTITY_HOME: path.join(dataDir, "home") },
    });
    writeCredentialRecord({
      dataDir,
      credential: await identity!.issueSessionCredential!("did:key:zAgent", {
        label: "agent",
        expiresInDays: 30,
      }),
      source: "cli",
      renownHeld: false,
    });
    const asked = renowns({ [OWN]: { rows: [] }, [LEGACY]: { rows: [] } });
    const v = verifier({ renownUrl: OWN, watch: false });
    expect(await v.refresh()).toEqual({
      asked: 0,
      held: 0,
      withdrawn: [],
      absent: 0,
      unanswered: 0,
    });
    expect(asked).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    // A host session's naming its Renown is asked there, like any other.
    const { id } = await record("did:key:zRenownSession", {
      source: "host-session",
      renownUrl: ISSUER,
    });
    renowns({ [ISSUER]: { rows: [] } });
    expect(await v.refresh()).toMatchObject({ asked: 1, absent: 1 });
    expect(readCredentialRecordCheck({ dataDir, id })?.absent).toBe(1);
  });

  it("backs off a record naming no Renown that no Renown holds: ten intervals, doubling, a day at most", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
    });
    renowns({ [OWN]: { rows: [] }, [LEGACY]: { rows: [] } });
    let clock = Date.now();
    const v = verifier({ renownUrl: OWN, watch: false, now: () => clock });
    const minute = 60_000;
    expect(await v.refresh()).toMatchObject({ asked: 1, absent: 1 });
    expect(readCredentialRecordCheck({ dataDir, id })).toEqual({
      at: new Date(clock).toISOString(),
      absent: 1,
    });
    // Not next pass, nor for ten intervals; then once more.
    clock += minute;
    expect(await v.refresh()).toMatchObject({ asked: 0 });
    clock += 8 * minute + 59_000;
    expect(await v.refresh()).toMatchObject({ asked: 0 });
    clock += 1_000;
    expect(await v.refresh()).toMatchObject({ asked: 1, absent: 1 });
    expect(readCredentialRecordCheck({ dataDir, id })?.absent).toBe(2);
    // Doubled: twenty intervals now. A restart reads the note the same.
    clock += 19 * minute;
    expect(await v.refresh()).toMatchObject({ asked: 0 });
    expect(
      await verifier({
        renownUrl: OWN,
        watch: false,
        now: () => clock,
      }).refresh(),
    ).toMatchObject({ asked: 0 });
    clock += minute;
    expect(await v.refresh()).toMatchObject({ asked: 1, absent: 1 });
    expect(readCredentialRecordCheck({ dataDir, id })?.absent).toBe(3);
    // Eight more such answers would pass a day: the wait caps there.
    for (let i = 0; i < 8; i++) {
      clock += 24 * 3_600_000;
      expect(await v.refresh()).toMatchObject({ asked: 1, absent: 1 });
    }
    expect(readCredentialRecordCheck({ dataDir, id })?.absent).toBe(11);
    clock += 24 * 3_600_000 - 1_000;
    expect(await v.refresh()).toMatchObject({ asked: 0 });
    clock += 1_000;
    expect(await v.refresh()).toMatchObject({ asked: 1 });
    // Held after all (the legacy Renown): the interval is back.
    renowns({ [OWN]: { rows: [] }, [LEGACY]: { rows: [rowOf(credential)] } });
    clock += 24 * 3_600_000;
    expect(await v.refresh()).toMatchObject({ asked: 1, held: 1 });
    expect(readCredentialRecordCheck({ dataDir, id })).toEqual({
      at: new Date(clock).toISOString(),
      absent: 0,
    });
    clock += minute;
    expect(await v.refresh()).toMatchObject({ asked: 1, held: 1 });
    // Revoked there: withdrawn here, whatever the pace was.
    renowns({
      [OWN]: { rows: [] },
      [LEGACY]: { rows: [rowOf(credential, true)] },
    });
    clock += minute;
    expect((await v.refresh()).withdrawn.map((w) => w.id)).toEqual([id]);
    expect(readCredentialWithdrawal({ dataDir, id })?.by).toBe("renown");
  });

  it("takes no step of the back-off on a part answer: a Renown down, the other absent", async () => {
    const credential = await issue();
    const { id } = writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
    });
    let clock = Date.now();
    const v = verifier({ renownUrl: OWN, watch: false, now: () => clock });
    // The host's own Renown does not list it; the legacy one does not answer.
    renowns({ [OWN]: { rows: [] }, [LEGACY]: { down: true } });
    expect(await v.refresh()).toMatchObject({
      asked: 1,
      absent: 0,
      unanswered: 1,
    });
    expect(readCredentialRecordCheck({ dataDir, id })).toBeUndefined();
    // The other way round, the same.
    renowns({ [OWN]: { down: true }, [LEGACY]: { rows: [] } });
    clock += 61_000;
    expect(await v.refresh()).toMatchObject({
      asked: 1,
      absent: 0,
      unanswered: 1,
    });
    expect(readCredentialRecordCheck({ dataDir, id })).toBeUndefined();
    // Asked again at the interval, not the back-off's pace; absent from both
    // (both answering) is the first step of it.
    renowns({ [OWN]: { rows: [] }, [LEGACY]: { rows: [] } });
    clock += 61_000;
    expect(await v.refresh()).toMatchObject({ asked: 1, absent: 1 });
    expect(readCredentialRecordCheck({ dataDir, id })?.absent).toBe(1);
    // Held by the one that answers, the other down: held all the same.
    renowns({ [OWN]: { down: true }, [LEGACY]: { rows: [rowOf(credential)] } });
    clock += 11 * 60_000;
    expect(await v.refresh()).toMatchObject({ asked: 1, held: 1 });
    expect(readCredentialRecordCheck({ dataDir, id })?.absent).toBe(0);
  });

  it("keeps the interval for a record naming its Renown, absent there or not", async () => {
    const credential = await issue();
    writeCredentialRecord({
      dataDir,
      credential,
      source: "cli",
      renownUrl: ISSUER,
    });
    renowns({ [ISSUER]: { rows: [] } });
    let clock = Date.now();
    const v = verifier({ renownUrl: OWN, watch: false, now: () => clock });
    expect(await v.refresh()).toMatchObject({ asked: 1, absent: 1 });
    clock += 61_000;
    expect(await v.refresh()).toMatchObject({ asked: 1, absent: 1 });
  });

  it("asks a Renown that gave no answer once a pass, and skips expired records", async () => {
    const live = await issue({ session: "did:key:zLive" });
    const other = await issue({ session: "did:key:zOther" });
    writeCredentialRecord({
      dataDir,
      credential: live,
      source: "cli",
      renownUrl: ISSUER,
    });
    writeCredentialRecord({
      dataDir,
      credential: other,
      source: "cli",
      renownUrl: ISSUER,
    });
    writeCredentialRecord({
      dataDir,
      credential: await issue({ session: "did:key:zOld", days: -1 }),
      source: "cli",
      renownUrl: ISSUER,
    });
    const asked = renowns({ [ISSUER]: { down: true } });
    const v = verifier({ renownUrl: OWN, watch: false });
    expect(await v.refresh()).toMatchObject({ asked: 2, unanswered: 2 });
    // One discovery attempt: the second record found its Renown down already.
    expect(asked).toHaveLength(1);
  });
});

describe("credential record requests", () => {
  it("are signed by the address and bound to their chain", async () => {
    const request: CredentialRecordRequest = {
      action: "enrol",
      host: "did:key:zHost",
      origin: "sb.test",
      nonce: "00ff",
      sessionDid: SESSION,
      credentialId: "urn:uuid:1",
    };
    const signature = await signCredentialRecordRequest(
      signAs(person),
      request,
      1,
    );
    expect(
      await recoverCredentialRecordRequestSigner(request, signature, 1),
    ).toBe(person.address);
    expect(
      await recoverCredentialRecordRequestSigner(request, signature, 137),
    ).not.toBe(person.address);
    expect(
      await recoverCredentialRecordRequestSigner(
        { ...request, host: "did:key:zElsewhere" },
        signature,
        1,
      ),
    ).not.toBe(person.address);
    // The origin is signed: a request relayed to another host does not verify.
    expect(
      await recoverCredentialRecordRequestSigner(
        { ...request, origin: "other.test" },
        signature,
        1,
      ),
    ).not.toBe(person.address);
    expect(await recoverCredentialRecordRequestSigner(request, "0x00", 1)).toBe(
      undefined,
    );
    expect(CREDENTIAL_ROUTES.enrol).toBe("/credentials/enrol");
  });
});
