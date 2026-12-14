import { describe, expect, it } from "vitest";
import {
  actions,
  create,
  createPreview,
  created,
  lastError,
  OWNER,
  run,
  SHA1,
  SHA2,
  T,
  T2,
} from "./helpers.js";

const { movePreview, setFollow, beginRollout, rolloutFailed } = actions;
const IMG = "cr.labs.example/acme-demo/cli:pr-42-1a2b3c4";

describe("Environment: the preview of a pull request", () => {
  it("is created small, public, on the shared server, following its image", () => {
    const d = run(
      createPreview({ owner: OWNER.toUpperCase().replace("0X", "0x") }),
    );
    expect(lastError(d)).toBe("");
    expect(d.state.global).toMatchObject({
      name: "invoicing-pr-42",
      subdomain: "invoicing-pr-42",
      owner: OWNER,
      app: { package: "@acme/demo", host: "cli" },
      follow: { kind: "IMAGE", value: "pr-42-1a2b3c4" },
      size: "SMALL",
      access: "PUBLIC",
      dedicatedDatabase: false,
      preview: {
        repository: "acme/invoicing",
        pullRequest: 42,
        branch: "feature/totals",
        commit: SHA1,
        pushedAt: T,
      },
      sync: { pending: true, error: null, since: T },
    });
  });

  it("is created once, and not over an environment people made", () => {
    expect(lastError(run(createPreview(), createPreview()))).toMatch(
      /already created/,
    );
    expect(lastError(run(created, createPreview()))).toMatch(/already created/);
  });

  it("refuses what is not a pull request's push", () => {
    expect(lastError(run(createPreview({ name: "Bad" })))).toMatch(/name/);
    expect(lastError(run(createPreview({ subdomain: "cr" })))).toMatch(
      /reserved/,
    );
    expect(lastError(run(createPreview({ tag: "pr 42" })))).toMatch(
      /tag of an image/,
    );
    expect(lastError(run(createPreview({ commit: "1a2b3c4" })))).toMatch(
      /40 hex digits/,
    );
    expect(lastError(run(createPreview({ branch: "../main" })))).toMatch(
      /not a branch/,
    );
    expect(lastError(run(createPreview({ pullRequest: 0 })))).toMatch(
      /pull request/,
    );
    expect(lastError(run(createPreview({ repository: "nobody" })))).toMatch(
      /not a repository/,
    );
    expect(lastError(run(createPreview({ owner: "nobody" })))).toMatch(
      /not an address/,
    );
    expect(lastError(run(createPreview({ host: "desktop" })))).toMatch(
      /installed on people's machines/,
    );
  });

  it("moves to a new push: the follow, the commit and when it was pushed", () => {
    const d = run(
      createPreview(),
      movePreview({
        tag: "pr-42-fedcba9",
        branch: "feature/totals",
        commit: SHA2,
        at: T2,
      }),
    );
    expect(lastError(d)).toBe("");
    expect(d.state.global.follow).toEqual({
      kind: "IMAGE",
      value: "pr-42-fedcba9",
    });
    expect(d.state.global.preview).toEqual({
      repository: "acme/invoicing",
      pullRequest: 42,
      branch: "feature/totals",
      commit: SHA2,
      pushedAt: T2,
    });
  });

  it("tries again after a failed rollout once there is a new push", () => {
    const d = run(
      createPreview(),
      beginRollout({
        version: "pr-42-1a2b3c4",
        image: IMG,
        withDump: false,
        at: T,
      }),
      rolloutFailed({ message: "crashed", at: T }),
      movePreview({
        tag: "pr-42-fedcba9",
        branch: "feature/totals",
        commit: SHA2,
        at: T2,
      }),
    );
    expect(d.state.global.rollout.followPaused).toBe(false);
  });

  it("rolls out the tag of its image as its version", () => {
    const d = run(
      createPreview(),
      beginRollout({
        version: "pr-42-1a2b3c4",
        image: IMG,
        withDump: false,
        at: T,
      }),
    );
    expect(lastError(d)).toBe("");
    expect(d.state.global.rollout.target).toEqual({
      version: "pr-42-1a2b3c4",
      image: IMG,
    });
  });

  it("only a preview moves, and only a preview follows an image", () => {
    expect(
      lastError(
        run(
          created,
          movePreview({
            tag: "pr-1-1a2b3c4",
            branch: "main",
            commit: SHA1,
            at: T,
          }),
        ),
      ),
    ).toMatch(/not the preview/);
    expect(
      lastError(
        run(create({ followKind: "IMAGE", followValue: "pr-1-1a2b3c4" })),
      ),
    ).toMatch(/Only a preview/);
    expect(
      lastError(
        run(created, setFollow({ kind: "IMAGE", value: "pr-1-1a2b3c4" })),
      ),
    ).toMatch(/Only a preview/);
  });

  it("does not follow anything but its pull request", () => {
    expect(
      lastError(
        run(createPreview(), setFollow({ kind: "TAG", value: "latest" })),
      ),
    ).toMatch(/moves with each push/);
  });
});
