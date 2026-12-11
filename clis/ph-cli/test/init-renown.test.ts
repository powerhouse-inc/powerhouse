import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import { loginPaths, loginPathsAt } from "@powerhousedao/shared/clis/identity";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectRenownForInit } from "../src/services/init-renown.js";

const A = "https://renown.acme.example";
const B = "https://renown.beta.example";
const ADA = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";

let root: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ph-init-renown-"));
  env = { PH_IDENTITY_HOME: path.join(root, "home") };
  vi.spyOn(os, "homedir").mockReturnValue(root);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

/** A login at `renownUrl` that has not expired, as `ph login` leaves it. */
function loggedInAt(renownUrl: string, expiresInMs = 86_400_000) {
  const { file } = loginPathsAt(renownUrl, env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({
      renownUrl,
      user: {
        address: ADA,
        chainId: 1,
        credential: {
          id: `urn:uuid:${renownUrl}`,
          expirationDate: new Date(Date.now() + expiresInMs).toISOString(),
        },
      },
    }),
  );
}

const project = () => path.join(root, "work", "my-app");

describe("ph init --renown", () => {
  it("needs a login at the Renown it names", () => {
    expect(() =>
      projectRenownForInit({ renown: A, projectPath: project(), env }),
    ).toThrow(`Run ph login --renown-url ${A} first.`);
    // An expired login is no login.
    loggedInAt(A, -60_000);
    expect(() =>
      projectRenownForInit({ renown: A, projectPath: project(), env }),
    ).toThrow(`Run ph login --renown-url ${A} first.`);
  });

  it("ties the project to the named Renown", () => {
    loggedInAt(A);
    expect(
      projectRenownForInit({
        renown: "https://Renown.Acme.Example/",
        projectPath: project(),
        env,
      }),
    ).toEqual({ renownUrl: A });
  });

  it("works with no login at all", () => {
    expect(projectRenownForInit({ projectPath: project(), env })).toEqual({});
  });

  it("leaves a project of the default Renown as it was", () => {
    loggedInAt(DEFAULT_RENOWN_URL);
    expect(fs.existsSync(loginPaths(env).file)).toBe(true);
    expect(projectRenownForInit({ projectPath: project(), env })).toEqual({});
  });

  it("takes the one login elsewhere and says so", () => {
    loggedInAt(A);
    expect(projectRenownForInit({ projectPath: project(), env })).toEqual({
      renownUrl: A,
      notice: `This project uses Renown ${A}, where you are logged in. Pass --renown to choose another.`,
    });
  });

  it("asks which with several logins", () => {
    loggedInAt(A);
    loggedInAt(B);
    expect(() => projectRenownForInit({ projectPath: project(), env })).toThrow(
      `You are logged in at ${A}, ${B}. Choose one: ph init --renown <url>`,
    );
  });

  it("applies none of this to the global ~/.ph project", () => {
    loggedInAt(A);
    loggedInAt(B);
    expect(
      projectRenownForInit({ projectPath: path.join(root, ".ph"), env }),
    ).toEqual({});
  });

  it("knows the global ~/.ph project through a symlinked home", () => {
    const real = path.join(root, "real-home");
    fs.mkdirSync(path.join(real, ".ph"), { recursive: true });
    const link = path.join(root, "link-home");
    fs.symlinkSync(real, link);
    vi.mocked(os.homedir).mockReturnValue(link);
    loggedInAt(A);
    loggedInAt(B);
    // ph-cmd runs setup-globals in ~/.ph; the child's cwd is the real path.
    expect(
      projectRenownForInit({ projectPath: path.join(real, ".ph"), env }),
    ).toEqual({});
  });
});
