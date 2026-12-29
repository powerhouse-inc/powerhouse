import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAuthStore } from "../src/auth/auth-store.js";
import {
  createLicenceCheck,
  createPublishPolicy,
  publishPolicyFrom,
  type PublishPolicyConfig,
} from "../src/auth/publish-policy.js";
import { createRegistryAuthPlugin } from "../src/auth/registry-auth-plugin.js";

const at = (c: string) => `0x${c.repeat(40)}`;
const did = (c: string) => `did:pkh:eip155:1:${at(c)}`;
const config: PublishPolicyConfig = {
  mode: "enforce",
  licenceUrl: "https://licences.test/check",
  licenceToken: "secret-token",
  allow: [at("a")],
  reservedScopes: ["@powerhousedao"],
  reservedAllow: [at("b")],
};
const holders = new Set([at("b"), at("c")]);
const licensed = vi.fn((address: string) =>
  Promise.resolve(holders.has(address)),
);
const policy = (over: Partial<PublishPolicyConfig> = {}, warn = vi.fn()) =>
  createPublishPolicy({ ...config, ...over }, { licensed, warn });

afterEach(() => vi.clearAllMocks());

describe("publish policy", () => {
  it("lets licence holders publish, and nobody else", async () => {
    expect(await policy()("pkg", did("c"))).toBeNull();
    expect(await policy()("pkg", did("9"))).toMatch(/Vetra Studio licence/);
  });

  it("asks no licence of listed accounts, however they are spelled", async () => {
    expect(
      await policy()("pkg", `did:pkh:eip155:1:0x${"A".repeat(40)}`),
    ).toBeNull();
    expect(await policy()("@powerhousedao/x", did("a"))).toBeNull();
    expect(licensed).not.toHaveBeenCalled();
  });

  it("keeps a reserved scope for its list, whoever has a licence", async () => {
    for (const name of ["@powerhousedao/ph-cli", "@PowerhouseDAO/ph-cli"]) {
      expect(await policy()(name, did("c"))).toMatch(/reserved/);
      expect(await policy()(name, did("b"))).toBeNull();
    }
    expect(await policy()("@powerhousedao-fake/x", did("c"))).toBeNull();
  });

  it("still wants a licence from those a reserved scope lists", async () => {
    holders.delete(at("b"));
    expect(await policy()("@powerhousedao/x", did("b"))).toMatch(/licence/);
    holders.add(at("b"));
  });

  it("refuses accounts that are no wallet", async () => {
    for (const name of ["alice", at("c"), "did:key:zabc", `${did("c")}x`]) {
      expect(await policy()("pkg", name)).toMatch(/Renown/);
    }
  });

  it("refuses while licences can't be checked", async () => {
    licensed.mockRejectedValueOnce(new Error("down"));
    expect(await policy()("pkg", did("c"))).toMatch(/can't be checked/);
  });

  it("only tells in report mode, and asks nothing when off", async () => {
    const warn = vi.fn();
    expect(await policy({ mode: "report" }, warn)("pkg", did("9"))).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/would refuse.*pkg.*0x9/),
    );
    licensed.mockRejectedValueOnce(new Error("down"));
    expect(await policy({ mode: "report" }, warn)("pkg", did("c"))).toBeNull();
    licensed.mockClear();
    expect(
      await policy({ mode: "off" })("@powerhousedao/x", "alice"),
    ).toBeNull();
    expect(licensed).not.toHaveBeenCalled();
  });
});

describe("licence check", () => {
  const answer = (body: unknown, status = 200) =>
    vi.fn(() => Promise.resolve(Response.json(body, { status })));

  it("remembers a yes for a short while and never a no", async () => {
    let now = 0;
    const yes = answer({ allowed: true });
    const check = createLicenceCheck(config, { fetch: yes, now: () => now });
    await check(at("c"));
    now = 59_000;
    expect(await check(at("c"))).toBe(true);
    expect(yes).toHaveBeenCalledTimes(1);
    now = 61_000;
    await check(at("c"));
    expect(yes).toHaveBeenCalledTimes(2);
    const no = answer({ allowed: false });
    const refuse = createLicenceCheck(config, { fetch: no, now: () => now });
    await refuse(at("d"));
    expect(await refuse(at("d"))).toBe(false);
    expect(no).toHaveBeenCalledTimes(2);
  });

  it("sends the address in the body and the token in the header", async () => {
    const fetch = vi.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(Response.json({ allowed: true })),
    );
    await createLicenceCheck(config, { fetch })(at("c"));
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(config.licenceUrl);
    expect(init.body).toBe(JSON.stringify({ address: at("c") }));
    expect(init.headers).toMatchObject({
      authorization: "Bearer secret-token",
    });
    expect(init.redirect).toBe("error");
  });

  it("fails on any answer but a clear yes or no", async () => {
    for (const f of [
      answer({ allowed: true }, 503),
      answer({}),
      answer({ allowed: "yes" }),
    ]) {
      await expect(
        createLicenceCheck(config, { fetch: f })(at("c")),
      ).rejects.toThrow();
    }
  });
});

describe("in the auth plugin", () => {
  const publish = (
    p: ReturnType<typeof createRegistryAuthPlugin>,
    user: string,
    name: string,
  ) =>
    new Promise<Error | null>((resolve) =>
      p.allow_publish({ name: user }, { name }, resolve),
    );

  it("a refused publisher doesn't get the package's name", async () => {
    const store = createMemoryAuthStore();
    const p = createRegistryAuthPlugin(store, undefined, policy());
    expect(await publish(p, did("9"), "pkg")).toMatchObject({ status: 403 });
    expect(await store.getOwners("pkg")).toBeNull();
    expect(await publish(p, did("c"), "pkg")).toBeNull();
  });

  it("a licence doesn't open somebody else's package", async () => {
    const store = createMemoryAuthStore();
    await store.claimOwner("pkg", did("b"));
    const p = createRegistryAuthPlugin(store, undefined, policy());
    expect(await publish(p, did("c"), "pkg")).toMatchObject({ status: 403 });
  });

  it("an owner can remove a package without a licence", async () => {
    const store = createMemoryAuthStore();
    await store.claimOwner("pkg", did("9"));
    const p = createRegistryAuthPlugin(store, undefined, policy());
    const err = await new Promise((resolve) =>
      p.allow_unpublish({ name: did("9") }, { name: "pkg" }, resolve),
    );
    expect(err).toBeNull();
  });
});

describe("settings", () => {
  it("is off by default", () => {
    expect(publishPolicyFrom({})).toBeUndefined();
    expect(publishPolicyFrom({ publishPolicy: "off" })).toBeUndefined();
  });

  it("reads lists, and refuses to start on a mistake", () => {
    const args = {
      publishPolicy: "report",
      licenceCheckUrl: "https://l.test/x",
      licenceCheckToken: "t",
      publishAllow: ` ${at("A")} ,${at("b")},`,
      reservedScopes: "@powerhousedao, @Vetra",
      reservedAllow: at("c"),
    };
    expect(publishPolicyFrom(args)).toEqual({
      mode: "report",
      licenceUrl: "https://l.test/x",
      licenceToken: "t",
      allow: [at("a"), at("b")],
      reservedScopes: ["@powerhousedao", "@vetra"],
      reservedAllow: [at("c")],
    });
    for (const bad of [
      { publishPolicy: "enforced" },
      { publishAllow: "0x12" },
      { reservedScopes: "powerhousedao" },
      { licenceCheckUrl: undefined },
      { licenceCheckToken: undefined },
    ]) {
      expect(() => publishPolicyFrom({ ...args, ...bad })).toThrow();
    }
  });
});
