import { captureIndexProbe } from "@powerhousedao/reactor";
import type {
  IModelIndexClient,
  IndexCatalog,
  IndexExplanation,
  IndexPage,
  IndexProbe,
  IndexQueryArgs,
  IndexQueryOptions,
  IndexSubscription,
  IndexSubscriptionHandlers,
} from "@powerhousedao/reactor";
import {
  canonicalIndexJson,
  indexFailure,
  IndexQueryError,
  isIndexError,
  type IndexHandle,
  type IndexHitOf,
} from "document-model";
import type { RouterBackend } from "../backend.js";
import { callerIdentity, IndexRoutes } from "./admission.js";
import { RoutedCursors } from "./cursors.js";
import {
  classify,
  openCut,
  readPartitions,
  revalidate,
  type Cut,
  type RouteCall,
} from "./cut.js";
import {
  evaluate,
  failureOf,
  inputsOf,
  seek,
  type RoutedResult,
} from "./evaluate.js";
import {
  capture,
  checkBudget,
  proofReferences,
  withinBudget,
  type ReadBudget,
} from "./request.js";
import { subscribe } from "./subscription.js";
import type { RoutingIndexOptions } from "./types.js";

async function retry(budget: ReadBudget) {
  checkBudget(budget);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  checkBudget(budget);
}

function explanation(
  cut: Cut,
  probe?: IndexExplanation["failure"],
): IndexExplanation {
  const { modes, limits, defaults, signature } = cut.entry;
  return {
    kind: "powerhouse.index-explanation",
    formatVersion: 1,
    binding: "matched",
    defaults,
    modes,
    limits,
    order: signature.key,
    steps: [
      "verify source access",
      "combine visible contributions",
      signature.kind === "ordered" ? "page in key order" : "rank visible rows",
    ],
    ...(probe !== undefined && { failure: probe }),
  };
}

export function routedIndexes(
  backends: readonly RouterBackend[],
  options: RoutingIndexOptions,
): IModelIndexClient {
  const cursors = new RoutedCursors(options);
  const routes = new IndexRoutes(backends, options, (plan, identity) =>
    cursors.withdrawReader(plan, identity),
  );

  function request(
    handle: IndexHandle,
    input: unknown,
    operation: RouteCall["operation"],
  ): RouteCall {
    const identity = callerIdentity(routes.caller());
    try {
      const plan = routes.resolve(handle);
      return {
        identity,
        plan,
        digest: handle.planDigest,
        kind: handle.kind,
        version: handle.formatVersion,
        operation,
        read: capture(input),
      };
    } catch {
      throw new IndexQueryError("INDEX_DENIED");
    }
  }

  function continuation(call: RouteCall, cursor: string) {
    const read = {
      signal: call.read?.signal,
      options: { ...call.read?.options, cursor },
    };
    return () => page({ ...call, operation: "query", read });
  }

  async function execute<T>(
    call: RouteCall,
    run: (budget: ReadBudget) => Promise<T>,
  ): Promise<T> {
    try {
      return await withinBudget(call.read, run);
    } catch (error) {
      if (
        isIndexError(error) &&
        (error.code === "INDEX_DENIED" ||
          (error.code === "INDEX_CURSOR_STALE" &&
            call.read?.token === undefined))
      )
        cursors.withdraw(call);
      throw error;
    }
  }

  async function page(
    call: RouteCall,
    observe?: (cut: Cut) => void,
    retain = true,
  ): Promise<IndexPage> {
    return execute(call, async (budget) => {
      for (;;) {
        const cut = await openCut(routes, call, budget);
        const position = cursors.resume(cut);
        const references = proofReferences(
          position?.proofs ?? [],
          call.read?.token,
        );
        const proofs = await classify(routes, cut, references, budget);
        if (!cut.current()) {
          await retry(budget);
          continue;
        }
        observe?.(cut);
        const pinned = position?.snapshot;
        const watch = pinned
          ? position.watch
          : cursors.capture(cut, budget.signal);
        try {
          const reads = pinned?.reads ?? (await readPartitions(cut, proofs));
          let result: RoutedResult | undefined;
          let error: IndexQueryError | undefined;
          try {
            result = pinned?.result ?? evaluate(call.plan.handle, cut, reads);
          } catch (cause) {
            error = indexFailure(cause);
          }
          const current = await revalidate(
            routes,
            call,
            cut,
            reads,
            references,
            proofs,
            !!pinned,
            budget,
          );
          if (!current || (!pinned && !watch.confirm(cut, reads))) {
            if (pinned) cursors.invalidate(cut);
            await retry(budget);
            continue;
          }
          if (!current.current()) {
            await retry(budget);
            continue;
          }
          cursors.resume(current);
          if (!result) throw error ?? new IndexQueryError("INDEX_UNAVAILABLE");
          if (position && position.scoring !== result.scoring)
            cursors.invalidate(cut);
          const { hits, more } = seek(
            call.plan.handle,
            cut,
            result,
            position?.last,
          );
          const response: IndexPage = {
            results: structuredClone(hits),
            coverage: cut.query.consistency,
            partial: result.partial,
            ...(result.ranking && { ranking: structuredClone(result.ranking) }),
          };
          if (!retain)
            return more ? { ...response, nextCursor: "more" } : response;
          return budget.deliver(() => {
            if (!more) {
              cursors.complete(cut);
              return response;
            }
            const nextCursor = cursors.save(
              current,
              hits[hits.length - 1],
              references,
              reads,
              result,
              watch,
              pinned,
            );
            return {
              ...response,
              nextCursor,
              next: continuation(call, nextCursor),
            };
          });
        } finally {
          if (!pinned) watch.detach(budget.signal);
        }
      }
    });
  }

  return Object.freeze<IModelIndexClient>({
    async queryIndex<H extends IndexHandle>(
      handle: H,
      ...args: IndexQueryArgs<NoInfer<H>>
    ) {
      return page(request(handle, args[0], "query")) as Promise<
        IndexPage<IndexHitOf<H>>
      >;
    },
    async inspectIndexes(): Promise<IndexCatalog> {
      const identity = callerIdentity(routes.caller());
      return withinBudget(undefined, async (budget) => {
        let previous = (await routes.catalog(identity, budget)).entries;
        for (;;) {
          const { entries, current } = await routes.catalog(identity, budget);
          if (
            canonicalIndexJson(previous) === canonicalIndexJson(entries) &&
            current()
          ) {
            return {
              kind: "powerhouse.index-catalog",
              formatVersion: 1,
              entries,
            };
          }
          previous = entries;
          await retry(budget);
        }
      });
    },
    async explainIndex<H extends IndexHandle>(
      handle: H,
      options: IndexQueryOptions<NoInfer<H>>,
      probe?: IndexProbe,
    ) {
      const call = request(handle, options, "explain");
      const resolveProbe = captureIndexProbe(probe);
      return execute(call, async (budget) => {
        for (;;) {
          const cut = await openCut(routes, call, budget);
          const target = resolveProbe(call.plan.handle);
          const position = cursors.resume(cut);
          const pinned = position?.snapshot;
          const references = proofReferences(
            position?.proofs ?? [],
            call.read?.token,
          );
          const proofs = await classify(routes, cut, references, budget);
          if (!cut.current()) {
            await retry(budget);
            continue;
          }
          const reads =
            pinned?.reads ??
            (target || references.length
              ? await readPartitions(cut, proofs, target)
              : []);
          const failure = target
            ? failureOf(inputsOf(call.plan.handle, cut, reads), target)
            : undefined;
          const current = await revalidate(
            routes,
            call,
            cut,
            reads,
            references,
            proofs,
            !!pinned,
            budget,
          );
          if (current?.current()) {
            cursors.resume(current);
            return explanation(current, failure);
          }
          if (!current && pinned) cursors.invalidate(cut);
          await retry(budget);
        }
      });
    },
    async subscribeIndex<H extends IndexHandle>(
      handle: H,
      options: IndexQueryOptions<NoInfer<H>>,
      handlers: IndexSubscriptionHandlers,
    ) {
      return subscribe(
        routes.options,
        request(handle, options, "subscribe"),
        handlers,
        page,
      ) as Promise<IndexSubscription<IndexHitOf<H>>>;
    },
  });
}
