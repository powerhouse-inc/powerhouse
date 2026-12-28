// @vitest-environment happy-dom
import { isDeepStrictEqual } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import {
  createPHStore,
  DriveProvider,
  PHStoreProvider,
  setPGliteDB,
  useRelationalDb,
} from "@powerhousedao/reactor-browser";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { createElement as h, Profiler } from "react";
import { expect, it, vi } from "vitest";
import { editors } from "../editors/editors.js";
import { WorkOrderIndex } from "../processors/work-order-index/index.js";

it("tracks open work orders and switches the live query between depots", async () => {
  const pg = await PGlite.create({ extensions: { live } });
  // The React hook starts asynchronous unsubscribe work on unmount.
  // Wait for PGlite to finish it before closing the database.
  const query = pg.live.query.bind(pg.live);
  const unsubscribing: Promise<void>[] = [];
  const subscriptions = vi
    .spyOn(pg.live, "query")
    .mockImplementation(async (...args) => {
      const handle = await query(...args);
      const unsubscribe = handle.unsubscribe.bind(handle);
      handle.unsubscribe = (...params) => {
        const result = unsubscribe(...params);
        unsubscribing.push(result);
        return result;
      };
      return handle;
    });
  try {
    setPGliteDB({ db: pg, isLoading: false, error: null });
    const { result } = renderHook(() => useRelationalDb());
    const db = result.current.db!;
    async function depot(id: string) {
      const drive = driveDocumentModelModule.utils.createDocument();
      drive.header.id = id;
      const name = WorkOrderIndex.getNamespace(id);
      const schema = await db.createNamespace<WorkOrderIndex>(name);
      const index = new WorkOrderIndex(name, {}, schema, id);
      await index.initAndUpgrade();
      return { drive, index };
    }

    const north = await depot("north-01");
    const south = await depot("south-02");
    await north.index.record("survey", false);
    await north.index.record("oil", true);
    await south.index.record("brakes", true);
    const store = createPHStore({ drives: [north.drive, south.drive] });
    const App = editors.find(
      (module) => module.config.id === "depot",
    )!.Component;
    const dispatch = () => {
      throw new Error("The badge has no drive writes");
    };
    // An unstable live-query callback can resubscribe on every render,
    // keeping act() open indefinitely. Count identical queries between
    // badge updates so a loop fails here instead of timing out the suite.
    const restartLimit = 50;
    let settledAt = 0;
    function checkSubscriptions() {
      const calls = subscriptions.mock.calls;
      if (calls.length - settledAt < restartLimit) return;
      const recent = calls.slice(-restartLimit);
      const [sql, parameters] = recent[0]!;
      if (
        recent.every(
          ([query, args]) =>
            query === sql && isDeepStrictEqual(args, parameters),
        )
      ) {
        throw new Error(
          `Open jobs restarted the same live query ${restartLimit} times without new input`,
        );
      }
    }
    const view = ({ drive }: typeof north) =>
      h(
        PHStoreProvider,
        { store },
        h(
          DriveProvider,
          { value: { drive, dispatch } },
          h(
            Profiler,
            { id: "Open jobs", onRender: checkSubscriptions },
            h(App, { document: drive, dispatch }),
          ),
        ),
      );
    const ui = await act(async () => render(view(north)));
    const count = async (expected: number) => {
      await waitFor(
        () =>
          expect(screen.getByLabelText("Open jobs").textContent?.trim()).toBe(
            String(expected),
          ),
        { timeout: 5000 },
      );
      settledAt = subscriptions.mock.calls.length;
    };
    await count(1);
    await act(async () => north.index.record("pump", false));
    await count(2);
    await act(async () => ui.rerender(view(south)));
    await count(0);
    await act(async () => north.index.record("pump", true));
    await count(0);
    await act(async () => south.index.record("brakes", false));
    await count(1);
    await act(async () => north.index.record("survey", true));
    await act(async () => south.index.record("plugs", false));
    await count(2);
    await act(async () => ui.rerender(view(north)));
    await count(0);
    await act(async () => north.index.record("oil", false));
    await count(1);
    await act(async () => north.index.record("oil", true));
    await count(0);
  } finally {
    cleanup();
    await Promise.allSettled(
      subscriptions.mock.results.map(({ value }) => value),
    );
    await Promise.all(unsubscribing);
    subscriptions.mockRestore();
    setPGliteDB({ db: null, isLoading: true });
    await pg.close();
  }
});
