/**
 * `ph mutate` run from a subfolder of a project: the project found from the
 * caller's folder (not the process's current folder) selects the Renown login,
 * so the project's `auth.renown.url` applies. The session is stubbed: no host,
 * no Renown.
 */
import {
  loginPathsAt,
  readActiveIdentity,
  selectedRenown,
} from "@powerhousedao/shared/clis/identity";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runMutate } from "../src/services/mutate.js";

const OTHER = "https://renown.other.test";
const BOB = "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359";

let root: string;
let project: string;
let home: string;
let opened: Record<string, unknown>[];

vi.mock("@renown/sdk/identity", () => ({
  openSession: (o: Record<string, unknown>) => {
    opened.push(o);
    return Promise.reject(new Error("stopped after the session was opened"));
  },
}));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ph-mutate-renown-"));
  project = path.join(root, "project");
  home = path.join(root, "identities");
  opened = [];
  fs.mkdirSync(path.join(project, "scripts", "nested"), { recursive: true });
  fs.writeFileSync(
    path.join(project, "package.json"),
    JSON.stringify({ name: "mutate-renown-test", private: true }),
  );
  fs.writeFileSync(
    path.join(project, "powerhouse.config.json"),
    JSON.stringify({ auth: { admins: [], renown: { url: OTHER } } }),
  );
  // A login at the project's Renown, in its own folder of the identity home.
  const paths = loginPathsAt(OTHER, { PH_IDENTITY_HOME: home });
  fs.mkdirSync(paths.dir, { recursive: true });
  fs.writeFileSync(
    paths.file,
    JSON.stringify({
      renownUrl: OTHER,
      user: {
        address: BOB,
        chainId: 1,
        networkId: "eip155",
        did: `did:pkh:eip155:1:${BOB.toLowerCase()}`,
        credential: {
          id: "urn:uuid:other",
          expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
        },
      },
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("ph mutate from a project subfolder", () => {
  it("selects the project's Renown from the caller's folder, not process.cwd()", async () => {
    // The process runs elsewhere (ph-cmd forwards the caller's folder).
    vi.spyOn(process, "cwd").mockReturnValue(root);
    const env = { PH_IDENTITY_HOME: home };
    const err: string[] = [];

    const code = await runMutate(
      {
        document: "doc",
        type: "SET_NAME",
        input: JSON.stringify({ name: "x" }),
        url: "http://127.0.0.1:1/graphql",
      },
      {
        out: () => undefined,
        err: (line) => err.push(line),
        env,
        cwd: path.join(project, "scripts", "nested"),
        interactive: false,
      },
    );

    expect(code).toBe(1);
    expect(err).toEqual(["Failed: stopped after the session was opened"]);
    expect(opened).toHaveLength(1);
    const projectDir = opened[0]!.projectDir as string;
    expect(path.resolve(projectDir)).toBe(path.resolve(project));
    // That folder names the Renown, and the login there is the one that acts.
    expect(selectedRenown({ projectDir }, env)).toEqual({
      url: OTHER,
      source: "project",
    });
    expect(readActiveIdentity({ projectDir, env })).toMatchObject({
      kind: "renown",
      address: BOB,
    });
    // process.cwd() names no project: it would have selected no Renown.
    expect(selectedRenown({ projectDir: root }, env).url).toBeUndefined();
  });
});
