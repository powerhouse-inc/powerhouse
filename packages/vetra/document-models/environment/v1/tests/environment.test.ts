import { describe, expect, it } from "vitest";
import {
  actions,
  ALICE,
  BOB,
  create,
  created,
  lastError,
  OWNER,
  run,
  T,
  T2,
} from "./helpers.js";

const {
  setFollow,
  setSize,
  setAccess,
  invite,
  setPersonAdmin,
  removePerson,
  addWaiting,
  dismissWaiting,
  transferOwnership,
  setStopped,
  markRemoving,
} = actions;

describe("Environment: creating one", () => {
  it("is private when created, owned by its creator, with nothing running", () => {
    const d = run(create({ owner: OWNER.toUpperCase().replace("0X", "0x") }));
    expect(lastError(d)).toBe("");
    expect(d.state.global).toStrictEqual({
      name: "demo",
      subdomain: "demo",
      owner: OWNER,
      app: { package: "@acme/demo", host: "cli" },
      follow: { kind: "TAG", value: "latest" },
      size: "SMALL",
      access: "PRIVATE",
      people: [],
      waiting: [],
      dedicatedDatabase: false,
      settings: [],
      secrets: [],
      files: [],
      settingsRevision: "",
      stopped: false,
      removing: false,
      rollout: {
        phase: "IDLE",
        phaseSince: null,
        running: null,
        target: null,
        failed: null,
        followPaused: false,
        waitingFor: null,
      },
      sync: { pending: true, error: null, since: T },
      preview: null,
    });
  });

  it("is created once", () => {
    expect(lastError(run(created, create({ name: "other" })))).toMatch(
      /already created/,
    );
  });

  it("refuses the names and addresses the chart refuses", () => {
    for (const name of [
      "Demo",
      "-demo",
      "d",
      "a_b",
      "x".repeat(32),
      'demo"} or {namespace="postgres',
    ])
      expect(lastError(run(create({ name })))).toMatch(/name/);
    for (const subdomain of [
      "cr",
      "registry",
      "grafana",
      "lb",
      "www",
      "labs",
      "argocd",
      "openbao",
      "api",
      "get",
      "a.b",
    ])
      expect(lastError(run(create({ subdomain })))).toMatch(/subdomain/);
  });

  it("keeps the names and subdomains of previews for the previews of pull requests", () => {
    expect(lastError(run(create({ name: "invoicing-pr-42" })))).toBe(
      "The name invoicing-pr-42 ends in -pr-<number>, which is kept for the previews of pull requests.",
    );
    expect(lastError(run(create({ subdomain: "invoicing-pr-7" })))).toMatch(
      /subdomain invoicing-pr-7 ends in -pr-<number>/,
    );
    for (const name of [
      "pr-42",
      "my-pr",
      "invoicing-pr-x",
      "invoicing-pr-42-x",
    ])
      expect(lastError(run(create({ name, subdomain: name })))).toBe("");
  });

  it("refuses an owner, a package, a host or a version that could not be one", () => {
    expect(lastError(run(create({ owner: "me" })))).toMatch(/not an address/);
    expect(lastError(run(create({ package: "@acme/Demo; rm" })))).toMatch(
      /package/,
    );
    expect(lastError(run(create({ host: "a/b" })))).toMatch(/host/);
    expect(lastError(run(create({ host: "desktop" })))).toMatch(
      /installed on people's machines/,
    );
    expect(
      lastError(run(create({ followKind: "VERSION", followValue: "latest" }))),
    ).toMatch(/version/);
    expect(
      lastError(
        run(create({ followKind: "TAG", followValue: "1.0.0 || true" })),
      ),
    ).toMatch(/tag/);
    expect(
      run(create({ followKind: "VERSION", followValue: "1.0.0" })).state.global
        .follow,
    ).toStrictEqual({ kind: "VERSION", value: "1.0.0" });
  });
});

describe("Environment: what it runs and who gets in", () => {
  it("follows another tag or a fixed version, and following starts again", () => {
    const d = run(created, setFollow({ kind: "VERSION", value: "1.2.0" }));
    expect(d.state.global.follow).toStrictEqual({
      kind: "VERSION",
      value: "1.2.0",
    });
    expect(
      lastError(run(created, setFollow({ kind: "VERSION", value: "dev" }))),
    ).toMatch(/version/);
    expect(
      lastError(run(created, setFollow({ kind: "TAG", value: "Not A Tag" }))),
    ).toMatch(/tag/);
    const paused = run(
      created,
      actions.beginRollout({
        version: "1.0.0",
        image: "i",
        withDump: false,
        at: T,
      }),
      actions.rolloutFailed({ message: "no", at: T }),
      setFollow({ kind: "TAG", value: "dev" }),
    );
    expect(paused.state.global.rollout.followPaused).toBe(false);
  });

  it("changes size and access", () => {
    const d = run(
      created,
      setSize({ size: "LARGE" }),
      setAccess({ access: "PROTECTED" }),
    );
    expect(d.state.global.size).toBe("LARGE");
    expect(d.state.global.access).toBe("PROTECTED");
  });

  it("invites a person, who stops waiting", () => {
    const d = run(
      created,
      addWaiting({ address: ALICE, at: T }),
      invite({
        address: ALICE.toUpperCase().replace("0X", "0x"),
        admin: false,
        by: OWNER,
        at: T2,
      }),
    );
    expect(d.state.global.people).toStrictEqual([
      { address: ALICE, admin: false, invitedBy: OWNER, invitedAt: T2 },
    ]);
    expect(d.state.global.waiting).toStrictEqual([]);
  });

  it("refuses an invitation that makes no sense", () => {
    expect(
      lastError(
        run(created, invite({ address: "x", admin: false, by: OWNER, at: T })),
      ),
    ).toMatch(/not an address/);
    expect(
      lastError(
        run(created, invite({ address: OWNER, admin: true, by: OWNER, at: T })),
      ),
    ).toMatch(/owner/);
    const twice = invite({ address: ALICE, admin: false, by: OWNER, at: T });
    expect(lastError(run(created, twice, twice))).toMatch(/already invited/);
  });

  it("holds at most 200 people", () => {
    const address = (i: number) => "0x" + i.toString(16).padStart(40, "0");
    const d = run(
      created,
      ...Array.from({ length: 201 }, (_, i) =>
        invite({ address: address(i + 1000), admin: false, by: OWNER, at: T }),
      ),
    );
    expect(d.state.global.people).toHaveLength(200);
    expect(lastError(d)).toMatch(/at most 200/);
  });

  it("makes a person an admin of the environment, and removes one", () => {
    const alice = invite({ address: ALICE, admin: false, by: OWNER, at: T });
    expect(
      run(created, alice, setPersonAdmin({ address: ALICE, admin: true })).state
        .global.people[0].admin,
    ).toBe(true);
    expect(
      lastError(run(created, setPersonAdmin({ address: BOB, admin: true }))),
    ).toMatch(/not invited/);
    expect(
      run(created, alice, removePerson({ address: ALICE })).state.global.people,
    ).toStrictEqual([]);
    expect(lastError(run(created, removePerson({ address: BOB })))).toMatch(
      /not invited/,
    );
  });

  it("the owner cannot be removed from the people, and ownership can be handed over", () => {
    expect(lastError(run(created, removePerson({ address: OWNER })))).toMatch(
      /owner/,
    );
    const d = run(
      created,
      invite({ address: ALICE, admin: false, by: OWNER, at: T }),
      transferOwnership({ to: ALICE, at: T2 }),
    );
    expect(d.state.global.owner).toBe(ALICE);
    // The previous owner stays, as an admin the new owner can remove.
    expect(d.state.global.people).toStrictEqual([
      { address: OWNER, admin: true, invitedBy: ALICE, invitedAt: T2 },
    ]);
    expect(
      lastError(run(created, transferOwnership({ to: "nobody", at: T }))),
    ).toMatch(/not an address/);
    expect(
      lastError(run(created, transferOwnership({ to: OWNER, at: T }))),
    ).toMatch(/already the owner/);
  });

  it("at most 50 wait at the gate, and one address waits once", () => {
    const address = (i: number) => "0x" + i.toString(16).padStart(40, "0");
    const d = run(
      created,
      ...Array.from({ length: 51 }, (_, i) =>
        addWaiting({ address: address(i + 1), at: T }),
      ),
      addWaiting({ address: address(51), at: T2 }),
    );
    expect(d.state.global.waiting).toHaveLength(50);
    expect(d.state.global.waiting[0].address).toBe(address(2));
    expect(d.state.global.waiting.at(-1)).toStrictEqual({
      address: address(51),
      at: T,
    });
    expect(
      lastError(run(created, addWaiting({ address: "x", at: T }))),
    ).toMatch(/not an address/);
  });

  it("the owner and the invited do not wait, and a waiting person can be dismissed", () => {
    const d = run(
      created,
      invite({ address: ALICE, admin: false, by: OWNER, at: T }),
      addWaiting({ address: ALICE, at: T }),
      addWaiting({ address: OWNER, at: T }),
    );
    expect(d.state.global.waiting).toStrictEqual([]);
    expect(
      run(
        created,
        addWaiting({ address: BOB, at: T }),
        dismissWaiting({ address: BOB }),
      ).state.global.waiting,
    ).toStrictEqual([]);
    expect(lastError(run(created, dismissWaiting({ address: BOB })))).toBe("");
  });

  it("is stopped and started, and marked for removal", () => {
    expect(
      run(created, setStopped({ stopped: true })).state.global.stopped,
    ).toBe(true);
    expect(
      run(
        created,
        setStopped({ stopped: true }),
        setStopped({ stopped: false }),
      ).state.global.stopped,
    ).toBe(false);
    expect(run(created, markRemoving()).state.global.removing).toBe(true);
  });
});
