import type {
  DocumentChangeEvent,
  IReactorReadClient,
} from "@powerhousedao/reactor";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { DRIVE_DOCUMENT_TYPES } from "../src/constants.js";
import { addDrivesEventHandler, setDrives } from "../src/hooks/drives.js";
import { getPHStore } from "../src/hooks/ph-store.js";
import { DOCUMENT_CHANGE_TYPE } from "../src/reactor-interop.js";
import { markLocalDriveWrite } from "../src/hooks/drive-nodes.js";
import {
  createDriveChangeHandler,
  refreshDrive,
  refreshDriveMembership,
} from "../src/reactor.js";
import { driveNodesCacheOf } from "./utils/drive-nodes.js";

function makeDrive(id: string, nodes = 0): DocumentDriveDocument {
  return {
    header: {
      id,
      slug: id,
      name: id,
      documentType: DRIVE_DOCUMENT_TYPES[0],
      revision: {},
    },
    state: {
      global: {
        name: id,
        icon: null,
        nodes: Array.from({ length: nodes }, (_, i) => ({
          id: `${id}-node-${i}`,
          kind: "file",
          name: `n${i}`,
          parentFolder: null,
        })),
      },
      local: {},
    },
  } as unknown as DocumentDriveDocument;
}

/** What a browser's `fetch` rejects with while the network is away. */
const networkIsAway = () => new TypeError("Failed to fetch");

/**
 * A read half whose `find` lists ids and whose `get` and `isServed` answer
 * from `held`. While `link.reachable` is false, every call fails as it does
 * without a network.
 */
function readClient(held: Map<string, DocumentDriveDocument>) {
  const link = { reachable: true };
  const whenReachable = <T>(answer: () => Promise<T>): Promise<T> =>
    link.reachable ? answer() : Promise.reject(networkIsAway());
  const find = vi.fn(
    (search: { type?: string }, view?: { scopes?: string[] }) =>
      whenReachable(() =>
        Promise.resolve({
          results:
            search.type === DRIVE_DOCUMENT_TYPES[0]
              ? [...held.values()].map((d) =>
                  view?.scopes?.length ? { header: d.header } : d,
                )
              : [],
          options: { cursor: "0", limit: 100 },
        }),
      ),
  );
  const get = vi.fn((id: string) =>
    whenReachable(() => {
      const drive = held.get(id);
      return drive
        ? Promise.resolve(drive)
        : Promise.reject(new Error(`Document not found: ${id}`));
    }),
  );
  const isServed = vi.fn((id: string) =>
    whenReachable(() => Promise.resolve(held.has(id))),
  );
  return {
    client: { find, get, isServed } as unknown as IReactorReadClient,
    find,
    get,
    isServed,
    link,
  };
}

function updated(...drives: DocumentDriveDocument[]): DocumentChangeEvent {
  return { type: DOCUMENT_CHANGE_TYPE.Updated, documents: drives };
}

function drivesInStore(): DocumentDriveDocument[] {
  return getPHStore()?.drives ?? [];
}

describe("drive refresh", () => {
  beforeAll(() => {
    addDrivesEventHandler();
  });

  beforeEach(() => {
    window.ph = {};
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    window.ph = {};
  });

  it("refreshDrive replaces one drive and fetches nothing else", async () => {
    const mail = makeDrive("mail", 3);
    const sektar = makeDrive("sektar", 1);
    setDrives([mail, sektar]);
    const held = new Map([
      ["mail", makeDrive("mail", 4)],
      ["sektar", sektar],
    ]);
    const { client, find, get } = readClient(held);

    await refreshDrive(client, "mail");

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("mail");
    expect(find).not.toHaveBeenCalled();
    const stored = drivesInStore();
    expect(stored.map((d) => d.header.id)).toEqual(["mail", "sektar"]);
    expect(stored[0].state.global.nodes).toHaveLength(4);
    expect(stored[1]).toBe(sektar);
  });

  it("refreshDrive drops a drive that is gone", async () => {
    setDrives([makeDrive("mail"), makeDrive("sektar")]);
    const { client } = readClient(new Map([["sektar", makeDrive("sektar")]]));

    await refreshDrive(client, "mail");

    expect(drivesInStore().map((d) => d.header.id)).toEqual(["sektar"]);
  });

  it("refreshDrive keeps a drive whose read failed because the network is away", async () => {
    const mail = makeDrive("mail", 3);
    setDrives([mail, makeDrive("sektar")]);
    const { client, link } = readClient(new Map([["mail", mail]]));
    link.reachable = false;

    await expect(refreshDrive(client, "mail")).rejects.toThrow(
      "Failed to fetch",
    );

    const stored = drivesInStore();
    expect(stored.map((d) => d.header.id)).toEqual(["mail", "sektar"]);
    expect(stored[0]).toBe(mail);
  });

  it("refreshDrive keeps a drive that is served but could not be read", async () => {
    const mail = makeDrive("mail", 3);
    setDrives([mail]);
    const { client, get } = readClient(new Map([["mail", mail]]));
    get.mockRejectedValue(new Error("did not answer within 30000 ms"));

    await expect(refreshDrive(client, "mail")).rejects.toThrow(
      "did not answer",
    );

    expect(drivesInStore()).toEqual([mail]);
  });

  it("refreshDrive drops a drive the caller may no longer read", async () => {
    setDrives([makeDrive("mail"), makeDrive("sektar")]);
    const { client, get, isServed } = readClient(
      new Map([["sektar", makeDrive("sektar")]]),
    );
    // The shapes a Switchboard refuses in: a GraphQL error, and a status.
    get.mockRejectedValue(new Error("Forbidden: insufficient permissions"));
    isServed.mockRejectedValue(
      Object.assign(new Error("GraphQL Error (Code: 403)"), {
        response: { status: 403 },
      }),
    );

    await refreshDrive(client, "mail");

    expect(drivesInStore().map((d) => d.header.id)).toEqual(["sektar"]);
  });

  it("refreshDrive keeps what another refresh stored while it was reading", async () => {
    const mail = makeDrive("mail", 1);
    setDrives([mail, makeDrive("sektar", 1)]);
    const newSektar = makeDrive("sektar", 2);
    const { client, get } = readClient(new Map([["sektar", newSektar]]));
    let answerMail: (drive: DocumentDriveDocument) => void = () => undefined;
    get.mockImplementationOnce(
      () => new Promise<DocumentDriveDocument>((r) => (answerMail = r)),
    );

    const readingMail = refreshDrive(client, "mail");
    await refreshDrive(client, "sektar");
    answerMail(makeDrive("mail", 2));
    await readingMail;

    const stored = drivesInStore();
    expect(stored.map((d) => d.state.global.nodes.length)).toEqual([2, 2]);
    expect(stored[1]).toBe(newSektar);
  });

  it("refreshDriveMembership lists headers only and loads just the new drive", async () => {
    const mail = makeDrive("mail", 3);
    setDrives([mail]);
    const held = new Map([
      ["mail", makeDrive("mail", 99)],
      ["trips", makeDrive("trips", 2)],
    ]);
    const { client, find, get } = readClient(held);

    await refreshDriveMembership(client);

    for (const call of find.mock.calls) {
      expect(call[1]).toEqual({ scopes: ["header"] });
    }
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("trips");
    const stored = drivesInStore();
    expect(stored.map((d) => d.header.id)).toEqual(["mail", "trips"]);
    // The held drive is kept as it was, not re-read.
    expect(stored[0]).toBe(mail);
  });

  it("an update re-reads that drive once per interval while it keeps changing", async () => {
    const mail = makeDrive("mail", 1);
    setDrives([mail, makeDrive("sektar")]);
    const held = new Map([
      ["mail", makeDrive("mail", 2)],
      ["sektar", makeDrive("sektar")],
    ]);
    const { client, find, get } = readClient(held);
    const handle = createDriveChangeHandler(client, { minIntervalMs: 10_000 });

    handle(updated(mail));
    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledTimes(1);

    // Five more changes inside the interval collapse into one re-read at its end.
    for (let i = 0; i < 5; i++) handle(updated(mail));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls.every((c) => c[0] === "mail")).toBe(true);
    expect(find).not.toHaveBeenCalled();
  });

  it("a write from this tab re-reads its drive at once, inside the interval", async () => {
    const mail = makeDrive("mail", 1);
    setDrives([mail]);
    const { client, get } = readClient(
      new Map([["mail", makeDrive("mail", 2)]]),
    );
    const handle = createDriveChangeHandler(client, { minIntervalMs: 10_000 });

    handle(updated(mail));
    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledTimes(1);

    // Someone else's change waits; then this tab writes.
    handle(updated(mail));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(get).toHaveBeenCalledTimes(1);
    markLocalDriveWrite("mail");
    handle(updated(mail));
    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledTimes(2);

    // The mark is spent, and the deferred re-read was folded into that one:
    // the next change waits out a fresh interval.
    handle(updated(mail));
    await vi.advanceTimersByTimeAsync(9_500);
    expect(get).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(600);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("an update invalidates that drive's node cache after the re-read", async () => {
    const mail = makeDrive("mail", 1);
    const sektar = makeDrive("sektar", 1);
    setDrives([mail, sektar]);
    getPHStore()!.driveNodes = driveNodesCacheOf(mail, sektar);
    const { client } = readClient(
      new Map([
        ["mail", makeDrive("mail", 2)],
        ["sektar", sektar],
      ]),
    );
    const handle = createDriveChangeHandler(client, { minIntervalMs: 10_000 });

    handle(updated(mail));
    await vi.advanceTimersByTimeAsync(0);

    expect(getPHStore()?.driveNodes?.has("mail")).toBe(false);
    expect(getPHStore()?.driveNodes?.has("sektar")).toBe(true);
  });

  it("a creation or deletion refreshes the membership, not every drive", async () => {
    setDrives([makeDrive("mail")]);
    const held = new Map([
      ["mail", makeDrive("mail")],
      ["new", makeDrive("new")],
    ]);
    const { client, find, get } = readClient(held);
    const handle = createDriveChangeHandler(client);

    handle({
      type: DOCUMENT_CHANGE_TYPE.Created,
      documents: [held.get("new")!],
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(find).toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("new");
    expect(drivesInStore().map((d) => d.header.id)).toEqual(["mail", "new"]);
  });

  it("a drive whose re-read failed stays and is read again until the reactor answers", async () => {
    const mail = makeDrive("mail", 1);
    setDrives([mail, makeDrive("sektar")]);
    getPHStore()!.driveNodes = driveNodesCacheOf(mail);
    const { client, get, link } = readClient(
      new Map([["mail", makeDrive("mail", 2)]]),
    );
    const onError = vi.fn();
    const handle = createDriveChangeHandler(client, {
      retryMs: 5_000,
      maxRetryMs: 30_000,
      onError,
    });

    link.reachable = false;
    handle(updated(mail));
    await vi.advanceTimersByTimeAsync(0);
    expect(drivesInStore()[0]).toBe(mail);
    expect(getPHStore()?.driveNodes?.has("mail")).toBe(true);

    // Still away at the first retry: the wait doubles.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(get).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(get).toHaveBeenCalledTimes(2);
    expect(drivesInStore().map((d) => d.header.id)).toEqual(["mail", "sektar"]);

    link.reachable = true;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(get).toHaveBeenCalledTimes(3);
    expect(drivesInStore()[0].state.global.nodes).toHaveLength(2);
    expect(getPHStore()?.driveNodes?.has("mail")).toBe(false);
    // One report for the failure, none for its retries; and no read after the answer.
    expect(onError).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("a drive deleted while the network was away goes once the reactor answers", async () => {
    setDrives([makeDrive("mail"), makeDrive("sektar")]);
    const { client, link } = readClient(
      new Map([["sektar", makeDrive("sektar")]]),
    );
    const handle = createDriveChangeHandler(client, { retryMs: 5_000 });

    link.reachable = false;
    handle(updated(makeDrive("mail")));
    await vi.advanceTimersByTimeAsync(0);
    expect(drivesInStore().map((d) => d.header.id)).toEqual(["mail", "sektar"]);

    link.reachable = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(drivesInStore().map((d) => d.header.id)).toEqual(["sektar"]);
  });

  it("a new drive whose first read failed is added once it can be read", async () => {
    const mail = makeDrive("mail");
    setDrives([mail]);
    const held = new Map([
      ["mail", mail],
      ["trips", makeDrive("trips", 2)],
      ["notes", makeDrive("notes", 1)],
    ]);
    const { client, get, find } = readClient(held);
    get.mockImplementationOnce(() => Promise.reject(networkIsAway()));
    const handle = createDriveChangeHandler(client, { retryMs: 5_000 });

    handle({
      type: DOCUMENT_CHANGE_TYPE.Created,
      documents: [held.get("trips")!],
    });
    await vi.advanceTimersByTimeAsync(0);
    // The drive that could be read is not held back by the one that could not.
    expect(drivesInStore().map((d) => d.header.id)).toEqual(["mail", "notes"]);

    find.mockClear();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(find).toHaveBeenCalled();
    expect(drivesInStore().map((d) => d.header.id)).toEqual([
      "mail",
      "trips",
      "notes",
    ]);
    expect(drivesInStore()[0]).toBe(mail);
  });

  it("a membership refresh that failed runs again and then drops a deleted drive", async () => {
    setDrives([makeDrive("mail"), makeDrive("sektar")]);
    const { client, link } = readClient(
      new Map([["sektar", makeDrive("sektar")]]),
    );
    const handle = createDriveChangeHandler(client, { retryMs: 5_000 });

    link.reachable = false;
    handle({
      type: DOCUMENT_CHANGE_TYPE.Deleted,
      documents: [],
      context: { childId: "mail" },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(drivesInStore().map((d) => d.header.id)).toEqual(["mail", "sektar"]);

    link.reachable = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(drivesInStore().map((d) => d.header.id)).toEqual(["sektar"]);
  });

  it("reports a failed refresh instead of throwing from the subscription", async () => {
    setDrives([makeDrive("mail")]);
    const client = {
      find: vi.fn(() => Promise.reject(new Error("offline"))),
      get: vi.fn(() => Promise.reject(new Error("offline"))),
    } as unknown as IReactorReadClient;
    const onError = vi.fn();
    const handle = createDriveChangeHandler(client, { onError });

    handle({
      type: DOCUMENT_CHANGE_TYPE.Deleted,
      documents: [],
      context: { childId: "x" },
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(drivesInStore().map((d) => d.header.id)).toEqual(["mail"]);
  });
});
