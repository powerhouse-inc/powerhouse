import { describe, expect, it, vi } from "vitest";
import {
  installRegistryOf,
  packageRegistryForInit,
  type InstallRegistryDeps,
} from "../src/services/init-registry.js";

/**
 * `ph init --renown`: the install a company Renown names (its app profile's
 * `service-discovery` link, the install's `/.well-known/powerhouse.json`)
 * gives the project its package registry. Renown, its switchboard and the
 * install are fakes; a failed lookup keeps the default and says so.
 */

const RENOWN = "https://renown.acme.example";
const SWITCHBOARD = "https://switchboard.acme.example/graphql";
const LABS = "https://labs.acme.example";
const REGISTRY = "https://registry.labs.acme.example";
const DISCOVERY = `${LABS}/.well-known/powerhouse.json`;

type Profile = { appDid: string; links: { id: string; url: string }[] };

/** Renown's discovery, its app profiles, and the discovery files they link. */
function fakeRenown(
  profiles: Profile[],
  files: Record<string, unknown>,
): InstallRegistryDeps & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    discover: vi.fn(() =>
      Promise.resolve({ endpoint: SWITCHBOARD, answered: true }),
    ),
    fetch: ((input: string | URL) => {
      const url = String(input);
      asked.push(url);
      if (url === "https://switchboard.acme.example/graphql/renown-stats") {
        return Promise.resolve(
          Response.json({
            data: { appProfiles: { items: profiles, next: null } },
          }),
        );
      }
      if (url in files) return Promise.resolve(Response.json(files[url]));
      return Promise.resolve(new Response(null, { status: 404 }));
    }) as typeof fetch,
  };
}

const LABS_PROFILE: Profile = {
  appDid: "did:key:zLabs",
  links: [{ id: "service-discovery", url: DISCOVERY }],
};
const LABS_FILE = {
  version: 1,
  packageRegistry: REGISTRY,
  renown: [RENOWN],
  labs: LABS,
};

describe("ph init --renown, the install's package registry", () => {
  it("is the registry of the install the Renown names", async () => {
    const renown = fakeRenown(
      [{ appDid: "did:key:zOther", links: [] }, LABS_PROFILE],
      { [DISCOVERY]: LABS_FILE },
    );
    // It names the app whose link it followed, so a stray one shows.
    expect(await packageRegistryForInit(RENOWN, renown)).toEqual({
      packageRegistryUrl: REGISTRY,
      notice: `This project publishes to ${REGISTRY}, the package registry of ${LABS}, which ${RENOWN} names through the service-discovery link of app did:key:zLabs.`,
    });
    expect(await installRegistryOf(RENOWN, renown)).toEqual({
      kind: "found",
      packageRegistry: REGISTRY,
      install: LABS,
      appDid: "did:key:zLabs",
    });
    expect(renown.discover).toHaveBeenCalledWith({
      baseUrl: RENOWN,
      timeoutMs: 3000,
    });
  });

  it("keeps the default, saying nothing, when the Renown names no install", async () => {
    expect(
      await packageRegistryForInit(
        RENOWN,
        fakeRenown([{ appDid: "did:key:zApp", links: [] }], {}),
      ),
    ).toEqual({});
  });

  it("reads no file that names another Renown or sits away from its install", async () => {
    const elsewhere = "https://cdn.example/powerhouse.json";
    const renown = fakeRenown(
      [
        LABS_PROFILE,
        {
          appDid: "did:key:zCopy",
          links: [{ id: "service-discovery", url: elsewhere }],
        },
      ],
      {
        [DISCOVERY]: { ...LABS_FILE, renown: ["https://renown.other.example"] },
        [elsewhere]: LABS_FILE,
      },
    );
    expect(await installRegistryOf(RENOWN, renown)).toEqual({
      kind: "none",
      reason: "no-install",
    });
  });

  it("keeps the default and says so when the Renown cannot be asked", async () => {
    const offline: InstallRegistryDeps = {
      discover: () => Promise.resolve({ answered: false }),
      fetch: (() => Promise.reject(new Error("offline"))) as typeof fetch,
    };
    const result = await packageRegistryForInit(RENOWN, offline);
    expect(result.packageRegistryUrl).toBeUndefined();
    expect(result.notice).toBe(
      `Could not ask ${RENOWN} for its install's package registry (its switchboard is not known): this project keeps the default registry. Set packageRegistryUrl in powerhouse.config.json later if it has one.`,
    );

    const failing = fakeRenown([], {});
    failing.fetch = (() =>
      Promise.reject(new Error("socket hang up"))) as typeof fetch;
    expect(await packageRegistryForInit(RENOWN, failing)).toMatchObject({
      notice: expect.stringContaining("(socket hang up)") as unknown,
    });
  });

  it("keeps the default when the Renown names two registries", async () => {
    const second = "https://labs2.acme.example/.well-known/powerhouse.json";
    const result = await packageRegistryForInit(
      RENOWN,
      fakeRenown(
        [
          LABS_PROFILE,
          {
            appDid: "did:key:zLabs2",
            links: [{ id: "service-discovery", url: second }],
          },
        ],
        {
          [DISCOVERY]: LABS_FILE,
          [second]: {
            ...LABS_FILE,
            labs: "https://labs2.acme.example",
            packageRegistry: "https://registry.labs2.acme.example",
          },
        },
      ),
    );
    expect(result.packageRegistryUrl).toBeUndefined();
    expect(result.notice).toContain("names several package registries");
  });

  it("asks nothing of a public Renown, or with no Renown", async () => {
    const renown = fakeRenown([LABS_PROFILE], { [DISCOVERY]: LABS_FILE });
    expect(
      await packageRegistryForInit("https://www.renown.id", renown),
    ).toEqual({});
    expect(
      await packageRegistryForInit("https://renown-staging.vetra.io/", renown),
    ).toEqual({});
    expect(await packageRegistryForInit(undefined, renown)).toEqual({});
    expect(renown.discover).not.toHaveBeenCalled();
    expect(renown.asked).toEqual([]);
  });
});
