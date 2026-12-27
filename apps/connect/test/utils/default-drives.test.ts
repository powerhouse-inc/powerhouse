// @vitest-environment happy-dom
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

// The module under test imports heavy runtime dependencies (the full
// reactor-browser action library, kysely/pglite, the renown SDK). Stub them
// out: only the drive-registration behaviour of addDefaultDrivesForNewReactor
// is under test here.
vi.mock("@powerhousedao/reactor-browser", () => ({
  addDrive: vi.fn(),
  addRemoteDrive: vi.fn(),
  getFullReactorClient: () =>
    window.ph?.fullReactorClient ?? window.ph?.reactorClientModule?.client,
  ChannelScheme: class {},
  // No store: the add does not wait for the drive to be listed.
  getPHStore: () => undefined,
  isDriveAuthError: vi.fn(() => false),
  ReactorBuilder: class {},
  ReactorClientBuilder: class {},
  setDriveMetadata: vi.fn(),
  trackDriveArrival: <T>(promise: Promise<T>) => promise,
  untilDriveListed: vi.fn(),
  waitForDocumentReady: vi.fn(),
}));
vi.mock("@renown/sdk", () => ({ createSignatureVerifier: vi.fn() }));
vi.mock("document-model", () => ({ ConsoleLogger: class {} }));
vi.mock("kysely", () => ({ Kysely: class {} }));
vi.mock("@powerhousedao/reactor", () => ({
  HardenedPGliteDialect: class {},
  ReactorEventTypes: {},
  SyncEventTypes: {},
  isDriveRemovedHereError: (error: Error) =>
    error.name === "DriveRemovedHereError",
}));
vi.mock("../../src/pglite.db.js", () => ({
  getReactorPGlite: vi.fn(),
  discardReactorPGlite: () => Promise.resolve(),
}));
vi.mock("../../src/utils/stored-documents-refused.js", () => ({
  toStoredDocumentsRefused: (error: unknown) => error,
}));
import {
  addDrive,
  addRemoteDrive,
  setDriveMetadata,
  waitForDocumentReady,
} from "@powerhousedao/reactor-browser";
import type { PHConnectDefaultDrive } from "@powerhousedao/shared/clis";
import {
  addDefaultDrivesForNewReactor,
  addDefaultDrivesThroughSignIn,
} from "../../src/utils/reactor.js";

function setPh(value: Record<string, unknown>): void {
  (window as unknown as { ph: Record<string, unknown> }).ph = value;
}

describe("addDefaultDrivesForNewReactor (issue #2838)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setPh({});
  });

  afterEach(() => {
    setPh({});
  });

  it("creates a local default drive with its configured id, metadata, and app", async () => {
    const isDocumentIdTaken = vi.fn().mockResolvedValue(false);
    setPh({
      reactorClientModule: { client: { write: { isDocumentIdTaken } } },
    });

    await addDefaultDrivesForNewReactor([
      {
        local: true,
        id: "drive-1",
        name: "My Drive",
        icon: "https://example.test/icon.png",
        app: "powerhouse/generic-drive-explorer",
      },
    ]);

    expect(isDocumentIdTaken).toHaveBeenCalledWith("drive-1");
    expect(addDrive).toHaveBeenCalledTimes(1);
    expect(addDrive).toHaveBeenCalledWith(
      {
        id: "drive-1",
        global: {
          name: "My Drive",
          icon: "https://example.test/icon.png",
        },
      },
      "powerhouse/generic-drive-explorer",
    );
    expect(addRemoteDrive).not.toHaveBeenCalled();
  });

  it("does not re-create a local drive whose id already exists", async () => {
    const isDocumentIdTaken = vi.fn().mockResolvedValue(true);
    setPh({
      reactorClientModule: { client: { write: { isDocumentIdTaken } } },
    });

    await addDefaultDrivesForNewReactor([
      { local: true, id: "drive-1", name: "My Drive" },
    ]);

    expect(isDocumentIdTaken).toHaveBeenCalledWith("drive-1");
    expect(addDrive).not.toHaveBeenCalled();
  });

  // A soft-deleted document keeps its id reserved on the create path, but
  // find() reports only live documents. Guarding with find() therefore
  // re-attempted addDrive on every boot after the user deleted the drive, and
  // every attempt failed with DocumentAlreadyExistsError.
  it("does not re-create a local default drive the user deleted", async () => {
    const find = vi.fn().mockResolvedValue({ results: [] });
    const isDocumentIdTaken = vi.fn().mockResolvedValue(true);
    setPh({
      reactorClientModule: { client: { find, write: { isDocumentIdTaken } } },
    });

    await addDefaultDrivesForNewReactor([
      { local: true, id: "drive-1", name: "My Drive" },
    ]);

    expect(isDocumentIdTaken).toHaveBeenCalledWith("drive-1");
    expect(find).not.toHaveBeenCalled();
    expect(addDrive).not.toHaveBeenCalled();
  });

  it("treats omitted local-drive metadata as empty name, null icon, no app", async () => {
    const isDocumentIdTaken = vi.fn().mockResolvedValue(false);
    setPh({
      reactorClientModule: { client: { write: { isDocumentIdTaken } } },
    });

    await addDefaultDrivesForNewReactor([{ local: true, id: "drive-1" }]);

    expect(addDrive).toHaveBeenCalledTimes(1);
    expect(addDrive).toHaveBeenCalledWith(
      { id: "drive-1", global: { name: "", icon: null } },
      undefined,
    );
  });

  // The remote/local union is discriminated on `url`, and ajv only validates
  // configs the `ph connect config` CLI writes -- a hand-edited entry with
  // neither field reaches the local path with no id to create under.
  it("ignores a local default drive entry that carries no id", async () => {
    const isDocumentIdTaken = vi.fn();
    setPh({
      reactorClientModule: { client: { write: { isDocumentIdTaken } } },
    });

    await addDefaultDrivesForNewReactor([
      { name: "Foo" } as unknown as PHConnectDefaultDrive,
    ]);

    expect(isDocumentIdTaken).not.toHaveBeenCalled();
    expect(addDrive).not.toHaveBeenCalled();
    expect(addRemoteDrive).not.toHaveBeenCalled();
  });

  it("keeps remote default drives on the existing registration path", async () => {
    (addRemoteDrive as Mock).mockResolvedValue("remote-drive-1");
    (setDriveMetadata as Mock).mockResolvedValue(undefined);
    (waitForDocumentReady as Mock).mockResolvedValue(undefined);
    const client = { find: vi.fn() };
    setPh({ reactorClient: client, reactorClientModule: { client } });

    await addDefaultDrivesForNewReactor([
      { url: "https://drive.example", name: "Drive", icon: null },
    ]);

    expect(addRemoteDrive).toHaveBeenCalledWith("https://drive.example");
    expect(waitForDocumentReady).toHaveBeenCalledWith(
      client,
      "remote-drive-1",
      {
        timeoutMs: 15_000,
      },
    );
    expect(setDriveMetadata).toHaveBeenCalledWith("remote-drive-1", {
      name: "Drive",
      icon: null,
    });
    expect(addDrive).not.toHaveBeenCalled();
  });

  it("runs local and remote entries concurrently without cross-interference", async () => {
    const isDocumentIdTaken = vi.fn().mockResolvedValue(false);
    (addRemoteDrive as Mock).mockResolvedValue("remote-drive-1");
    (setDriveMetadata as Mock).mockResolvedValue(undefined);
    (waitForDocumentReady as Mock).mockResolvedValue(undefined);
    const client = { write: { isDocumentIdTaken } };
    setPh({ reactorClient: client, reactorClientModule: { client } });

    await addDefaultDrivesForNewReactor([
      { url: "https://drive.example" },
      { local: true, id: "drive-1" },
    ]);

    expect(addRemoteDrive).toHaveBeenCalledTimes(1);
    expect(addDrive).toHaveBeenCalledTimes(1);
    expect(addDrive).toHaveBeenCalledWith(
      { id: "drive-1", global: { name: "", icon: null } },
      undefined,
    );
  });
});

describe("addDefaultDrivesThroughSignIn", () => {
  const url = "http://localhost:7540/d/sektar";
  const other = "http://localhost:7540/d/mail";
  const person = { address: "0xabc" };

  function fakeRenown(user?: typeof person) {
    const listeners = new Set<(user?: typeof person) => void>();
    return {
      user,
      on: vi.fn((_event: string, listener: (user?: typeof person) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }),
      emit(next?: typeof person) {
        this.user = next;
        for (const listener of [...listeners]) listener(next);
      },
    };
  }

  // What a host behind sign-in answers: not an auth error, a 404.
  async function refuseThenWait(run: Promise<void>) {
    await vi.runAllTimersAsync();
    await run;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    setPh({});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    setPh({});
  });

  it("adds at sign-in the drives a signed-out person could not reach", async () => {
    const add = addRemoteDrive as Mock;
    add.mockRejectedValueOnce(new Error("404"));
    add.mockRejectedValueOnce(new Error("404"));
    add.mockRejectedValueOnce(new Error("404"));
    add.mockResolvedValueOnce("drive-id");
    const renown = fakeRenown();

    await refuseThenWait(
      addDefaultDrivesThroughSignIn(renown as never, [{ url }]),
    );
    expect(add).toHaveBeenCalledTimes(3);

    renown.emit(person);
    await vi.runAllTimersAsync();

    expect(add).toHaveBeenCalledTimes(4);
    expect(add).toHaveBeenLastCalledWith(url);
  });

  it("asks again only for the drives it missed, and only once", async () => {
    const add = addRemoteDrive as Mock;
    add.mockImplementation((drive: string) =>
      drive === url && add.mock.calls.length < 5
        ? Promise.reject(new Error("404"))
        : Promise.resolve("drive-id"),
    );
    const renown = fakeRenown();

    await refuseThenWait(
      addDefaultDrivesThroughSignIn(renown as never, [{ url }, { url: other }]),
    );
    const before = add.mock.calls.length;

    renown.emit(person);
    renown.emit(person);
    await vi.runAllTimersAsync();

    expect(add.mock.calls.slice(before)).toEqual([[url]]);
  });

  it("asks at once if the person signed in during the attempts", async () => {
    const add = addRemoteDrive as Mock;
    add.mockRejectedValueOnce(new Error("404"));
    add.mockRejectedValueOnce(new Error("404"));
    add.mockRejectedValueOnce(new Error("404"));
    add.mockResolvedValueOnce("drive-id");
    const renown = fakeRenown();

    const run = addDefaultDrivesThroughSignIn(renown as never, [{ url }]);
    renown.user = person;
    await refuseThenWait(run);

    expect(add).toHaveBeenCalledTimes(4);
    expect(renown.on).not.toHaveBeenCalled();
  });

  it("does not wait for a sign-in when the person was already signed in", async () => {
    (addRemoteDrive as Mock).mockRejectedValue(new Error("404"));
    const renown = fakeRenown(person);

    await refuseThenWait(
      addDefaultDrivesThroughSignIn(renown as never, [{ url }]),
    );

    expect(renown.on).not.toHaveBeenCalled();
  });

  it("does not wait for a sign-in when nothing was missed", async () => {
    (addRemoteDrive as Mock).mockResolvedValue("drive-id");
    const renown = fakeRenown();

    await refuseThenWait(
      addDefaultDrivesThroughSignIn(renown as never, [{ url }]),
    );

    expect(renown.on).not.toHaveBeenCalled();
  });

  it("leaves a drive removed in this browser alone: no retry, now or at sign-in", async () => {
    const add = addRemoteDrive as Mock;
    add.mockRejectedValue(
      Object.assign(new Error("removed"), { name: "DriveRemovedHereError" }),
    );
    const renown = fakeRenown();

    await refuseThenWait(
      addDefaultDrivesThroughSignIn(renown as never, [{ url }]),
    );

    expect(add).toHaveBeenCalledTimes(1);
    expect(renown.on).not.toHaveBeenCalled();
  });

  it("ignores a sign-out", async () => {
    const add = addRemoteDrive as Mock;
    add.mockRejectedValue(new Error("404"));
    const renown = fakeRenown();

    await refuseThenWait(
      addDefaultDrivesThroughSignIn(renown as never, [{ url }]),
    );
    renown.emit(undefined);
    await vi.runAllTimersAsync();

    expect(add).toHaveBeenCalledTimes(3);
  });
});
