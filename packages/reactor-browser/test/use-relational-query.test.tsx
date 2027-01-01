import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import { RelationalDbProcessor } from "@powerhousedao/shared/processors";
import { afterEach, expect, it, vi } from "vitest";
import { renderHook } from "vitest-browser-react";
import { setPGliteDB } from "../src/pglite/usePGlite.js";
import { useRelationalQuery } from "../src/relational/hooks/useRelationalQuery.js";
import { relationalKysely } from "../src/relational/utils/relational-dialect.js";

const compiled = () => ({ sql: "select 1 as value" });

afterEach(() => {
  setPGliteDB({ db: null, isLoading: false, error: null });
  vi.restoreAllMocks();
});

it("catches failed cleanup even if the query opens after unmount", async () => {
  const pg = await PGlite.create({ extensions: { live } });
  const db = relationalKysely(pg);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const opened = await pg.live.query(compiled().sql);
    const pending = Promise.withResolvers<typeof opened>();
    const error = new Error("session retired");
    const unsubscribe = vi
      .spyOn(opened, "unsubscribe")
      .mockRejectedValueOnce(error);
    const watch = vi
      .spyOn(pg.live, "query")
      .mockReturnValueOnce(pending.promise);
    setPGliteDB({ db: pg, isLoading: false, error: null });
    const hook = await renderHook(() =>
      useRelationalQuery(RelationalDbProcessor, "drive", compiled),
    );
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    await hook.unmount();
    pending.resolve(opened);
    await vi.waitFor(() =>
      expect(warning).toHaveBeenCalledWith(
        "PGlite live query unsubscribe failed",
        error,
      ),
    );
    expect(unsubscribe).toHaveBeenCalledOnce();
  } finally {
    await db.destroy();
    await pg.close();
  }
});

it("does not retry a watch that failed after its consumer unmounted", async () => {
  const pg = await PGlite.create({ extensions: { live } });
  const db = relationalKysely(pg);
  try {
    const pending = Promise.withResolvers<never>();
    const watch = vi
      .spyOn(pg.live, "query")
      .mockReturnValueOnce(pending.promise);
    setPGliteDB({ db: pg, isLoading: false, error: null });
    const hook = await renderHook(() =>
      useRelationalQuery(RelationalDbProcessor, "drive", compiled),
    );
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    await hook.unmount();
    vi.useFakeTimers();
    pending.reject(new Error("relation does not exist"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(watch).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
    await db.destroy();
    await pg.close();
  }
});
