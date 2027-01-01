import type { LiveQueryResults } from "@electric-sql/pglite/live";
import type {
  IRelationalQueryBuilder,
  RelationalDbProcessorClass,
} from "@powerhousedao/shared/processors";
import { useEffect, useState } from "react";
import { useRelationalDb } from "./useRelationalDb.js";

export type QueryCallbackReturnType = {
  sql: string;
  parameters?: readonly unknown[];
};

export type useRelationalQueryOptions = {
  // Whether to hash the namespace to avoid namespace size limit. True by default
  hashNamespace?: boolean;
};

const MAX_RETRIES = 5;
const RETRY_DELAY = 200;

const isRelationNotExistError = (error: unknown): boolean => {
  const errorMessage =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String(error);

  return (
    errorMessage.toLowerCase().includes("relation") &&
    errorMessage.toLowerCase().includes("does not exist")
  );
};

export function useRelationalQuery<Schema, T = unknown, TParams = undefined>(
  ProcessorClass: RelationalDbProcessorClass<Schema>,
  driveId: string,
  queryCallback: (
    db: IRelationalQueryBuilder<Schema>,
    parameters?: TParams,
  ) => QueryCallbackReturnType,
  parameters?: TParams,
  _options?: useRelationalQueryOptions,
) {
  const [result, setResult] = useState<LiveQueryResults<T> | null>(null);
  const [queryLoading, setQueryLoading] = useState(true);
  const [error, setError] = useState<Error | undefined>(undefined);
  const relationalDb = useRelationalDb<Schema>();

  useEffect(() => {
    setError(undefined);
    setQueryLoading(true);
    setResult(null);
    const database = relationalDb.db;
    if (!database) return;

    const builder = ProcessorClass.query(driveId, database);
    const compiled = queryCallback(builder, parameters);
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => Promise<void>) | undefined;

    function close(stop: () => Promise<void>) {
      void Promise.resolve()
        .then(stop)
        .catch((error: unknown) => {
          console.warn("PGlite live query unsubscribe failed", error);
        });
    }

    const open = async (attempt: number) => {
      try {
        const live = await database.live.query<T>(
          compiled.sql,
          compiled.parameters ? [...compiled.parameters] : [],
          (next) => {
            if (disposed) return;
            setResult(next);
            setQueryLoading(false);
          },
        );
        const stop = () => live.unsubscribe();
        if (disposed) close(stop);
        else unsubscribe = stop;
      } catch (err: unknown) {
        if (disposed) return;
        if (isRelationNotExistError(err) && attempt < MAX_RETRIES) {
          retry = setTimeout(() => void open(attempt + 1), RETRY_DELAY);
          return;
        }
        setQueryLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    };
    void open(0);
    return () => {
      disposed = true;
      clearTimeout(retry);
      if (unsubscribe) close(unsubscribe);
    };
  }, [relationalDb.db, ProcessorClass, driveId, queryCallback, parameters]);

  return {
    isLoading: relationalDb.isLoading || queryLoading,
    error: error || relationalDb.error,
    result,
  } as const;
}
