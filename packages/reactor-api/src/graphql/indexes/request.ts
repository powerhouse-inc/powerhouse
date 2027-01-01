import {
  bindModelIndexes,
  captureIndexCatalogRevision,
  combineReadIndexBarriers,
  getInstalledIndexes,
  readIndexCallerJob,
  supportsModelIndexes,
  withdrawReaderIndexCursors,
  type ConsistencyToken,
  type JobInfo,
  type IModelIndexClient,
  type IndexReadAccess,
} from "@powerhousedao/reactor";
import {
  defaultIndexLimits,
  indexId,
  IndexQueryError,
  isIndexError,
  verifyIndexDigest,
  type IndexHandle,
  type IndexId,
  type IndexLimits,
  type SubgraphIndexBinding,
} from "document-model";
import { randomUUID } from "node:crypto";
import type { IndexRoutesConfig } from "../../api-config.js";
import type { AuthService } from "../../services/auth.service.js";
import { runAsCaller } from "../../services/host-session-scope.js";
import { getAuthContext } from "../gateway/auth-middleware.js";
import type { Context } from "../types.js";
import { indexRequest, setRequestScope } from "./context.js";
import {
  observeRelease,
  verifyRelease,
  type ReleaseBatch,
  type ReleaseCheck,
} from "./release.js";
import { readIndexField } from "./execute.js";
import {
  indexDeadline,
  mergeIndexSignals,
  requireTime,
  retryIndexRead,
  withinDeadline,
} from "./read-control.js";
import { CursorDelivery } from "./cursor-delivery.js";
import {
  admitsData,
  authorizeSource,
  type IndexPermissions,
} from "./authorization.js";

export type IndexPublication = {
  readonly name: string;
  readonly signature: string;
  readonly signatures: ReadonlyMap<string, string>;
  readonly bindings: ReadonlyMap<string, SubgraphIndexBinding>;
  readonly computed: readonly string[];
};

export type InternalIndexRoute = "workflow" | "tool" | "routed";
type InternalDispatch = {
  readonly indexRoute?: InternalIndexRoute;
  readonly indexMaxPageSize?: number;
  readonly user?: Context["user"];
};
const internalRoutes = new WeakMap<Request, InternalDispatch>();
const fieldDeadlines = new WeakMap<Request, Map<number, AbortSignal>>();

export function setInternalIndexRoute(
  request: Request,
  { indexRoute, indexMaxPageSize, user }: InternalDispatch,
) {
  if (
    indexMaxPageSize !== undefined &&
    (!Number.isSafeInteger(indexMaxPageSize) || indexMaxPageSize < 1)
  ) {
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  }
  internalRoutes.set(request, { indexRoute, indexMaxPageSize, user });
}

export function requestCaller(request: Request) {
  return internalRoutes.get(request)?.user ?? getAuthContext(request)?.user;
}

/** The class is valid, but the host cannot currently bind its installed plan. */
export class IndexPublicationUnavailable extends Error {
  readonly publication: IndexPublication;
  constructor(publication: IndexPublication, reason: string) {
    super("PH-DM-INDEX-BINDING: " + reason);
    this.publication = publication;
  }
}

function bindingError(reason: string): never {
  throw new Error("PH-DM-INDEX-BINDING: " + reason);
}

function sameId(a: IndexId, b: IndexId) {
  return a.length === b.length && a.every((part, i) => part === b[i]);
}

function publicPlan(installed: readonly IndexHandle[], id: IndexId) {
  const matches = installed.filter(
    (plan) => plan.scope === "global" && sameId(indexId(plan), id),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function audiencesOf(handle: IndexHandle): string[] {
  const inherited = handle.dependencies.flatMap((dep) => dep.audiences ?? []);
  return [
    ...new Set(
      handle.access?.audience
        ? [handle.access.audience, ...inherited]
        : inherited,
    ),
  ];
}

type FieldRoute = {
  readonly publication: IndexPublication;
  readonly coordinate: string;
  readonly binding: SubgraphIndexBinding;
};

function publicationIdentity(
  publication: IndexPublication,
  coordinate: string,
  plan?: IndexHandle,
) {
  return JSON.stringify([
    publication.signatures.get(coordinate),
    plan && indexId(plan),
    plan?.planDigest,
  ]);
}

export type IndexRequest = {
  readonly cursors: CursorDelivery;
  readonly route: "typed" | InternalIndexRoute;
  readonly limits: IndexLimits;
  readonly signal: AbortSignal;
  readonly signalFor: (timeoutMs: number) => AbortSignal;
  readonly typed: () => IModelIndexClient;
  readonly readJob: (jobId: string) => Promise<JobInfo>;
  readonly combineBarriers: (
    tokens: readonly ConsistencyToken[],
  ) => Promise<string>;
  readonly accepts: (field: FieldRoute) => Promise<boolean>;
  readonly executeField: (
    name: string,
    coordinate: string,
    args: unknown,
  ) => Promise<unknown>;
  readonly beforeRelease: (check: ReleaseCheck, deadline?: AbortSignal) => void;
  readonly release: ReleaseCheck;
};

export { bindIndexContext, indexRequest } from "./context.js";

export function typedIndexClient(ctx: Context): IModelIndexClient {
  return indexRequest(ctx).typed();
}

const indexMethods = new Set<PropertyKey>([
  "queryIndex",
  "inspectIndexes",
  "explainIndex",
  "subscribeIndex",
]);

export function withoutStandaloneIndexes<T extends object>(client: T): T {
  const raw = "read" in client ? client.read : undefined;
  const read =
    raw && typeof raw === "object" && raw !== client
      ? withoutStandaloneIndexes(raw)
      : raw;
  if (read === raw && !Array.from(indexMethods).some((key) => key in client))
    return client;
  const denied = () => Promise.reject(new IndexQueryError("INDEX_DENIED"));
  return new Proxy(client, {
    get(target, key): unknown {
      if (indexMethods.has(key)) return denied;
      if (key === "read") return read;
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" && key !== "valueOf"
        ? (value.bind(target) as unknown)
        : value;
    },
    getOwnPropertyDescriptor(target, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
      if (!descriptor || (!indexMethods.has(key) && key !== "read"))
        return descriptor;
      return {
        configurable: descriptor.configurable,
        enumerable: descriptor.enumerable,
        value: key === "read" ? read : denied,
      };
    },
  });
}

type HostDependencies = IndexPermissions & { readonly auth?: AuthService };

export class IndexHost {
  readonly #services: HostDependencies;
  readonly #config: IndexRoutesConfig;
  readonly #tenant = randomUUID();
  readonly #plans = new Map<string, string>();
  readonly #toolReferences = new Map<string, string>();
  readonly #fields = new Map<string, string>();
  // An old gateway can still serve an earlier instance during a swap.
  // Pending approvals apply to all instances of the same publication.
  readonly #suspended = new Map<
    string,
    { publication: IndexPublication; blocked: ReadonlySet<string> }
  >();
  readonly limits: IndexLimits;
  readonly maxFields: number;

  constructor(services: HostDependencies, config: IndexRoutesConfig = {}) {
    this.#services = services;
    this.#config = config;
    const {
      pageSize = defaultIndexLimits.maxPageSize,
      timeoutMs = defaultIndexLimits.maxTimeoutMs,
      fields = 100,
    } = config.limits ?? {};
    for (const value of [pageSize, timeoutMs, fields]) {
      if (!Number.isSafeInteger(value) || value < 1)
        bindingError("Invalid index limit.");
    }
    if (
      pageSize > defaultIndexLimits.maxPageSize ||
      timeoutMs > defaultIndexLimits.maxTimeoutMs
    )
      bindingError("Unsupported index limit.");
    this.limits = Object.freeze({
      ...defaultIndexLimits,
      defaultPageSize: Math.min(defaultIndexLimits.defaultPageSize, pageSize),
      maxPageSize: pageSize,
      maxTimeoutMs: timeoutMs,
    });
    this.maxFields = fields;
    const routes = config.routes?.filter((entry) => entry.kind !== "graphql");
    if (!routes?.length) return;
    const installed = getInstalledIndexes(services.read);
    for (const route of routes) {
      if (!["typed", "workflow", "tool", "routed"].includes(route.kind))
        bindingError("Unknown route.");
      for (const id of route.plans) {
        const key = JSON.stringify([route.kind, id]);
        const handle = publicPlan(installed, id);
        if (!handle)
          bindingError("Unresolved plan " + JSON.stringify(id) + ".");
        this.#plans.set(key, handle.planDigest);
        if (route.kind === "tool") this.#toolReferences.set(key, randomUUID());
      }
    }
  }

  // One reference per approved tool plan for the lifetime of this host.
  // Only the reference is public. It conveys no authorization.
  toolBinding(id: IndexId) {
    const key = JSON.stringify(["tool", id]);
    const reference = this.#toolReferences.get(key);
    const planDigest = this.#plans.get(key);
    if (reference && planDigest) return { reference, planDigest };
  }

  #policy(name: string) {
    const { audiences, resolvePolicy } = this.#config;
    const ref =
      audiences && Object.hasOwn(audiences, name) ? audiences[name] : undefined;
    if (
      !ref?.policy.trim() ||
      !Number.isSafeInteger(ref.version) ||
      ref.version < 1
    )
      return;
    return resolvePolicy?.(ref);
  }

  #validatePolicies(names: string[]) {
    for (const name of names) {
      if (typeof this.#policy(name) !== "function")
        bindingError("Unresolved policy " + name + ".");
    }
  }

  #installed(handle: IndexHandle) {
    const matches = getInstalledIndexes(this.#services.read).filter(
      (installed) =>
        installed.source === handle.source &&
        installed.name === handle.name &&
        installed.planDigest === handle.planDigest &&
        installed.scope === "global" &&
        ((handle.source === "package" && !handle.packageName) ||
          sameId(indexId(installed), indexId(handle))),
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  suspend(publication: IndexPublication, replacement?: IndexPublication) {
    const blocked = new Set<string>();
    for (const [coordinate, { definition, handle }] of publication.bindings) {
      if (definition.role === "container") continue;
      const installed = handle && this.#installed(handle);
      const approved = this.#fields.get(
        JSON.stringify([publication.name, coordinate]),
      );
      if (
        !replacement ||
        replacement.signatures.get(coordinate) !==
          publication.signatures.get(coordinate) ||
        (handle && !installed) ||
        (approved &&
          approved !== publicationIdentity(publication, coordinate, installed))
      )
        blocked.add(coordinate);
    }
    this.#suspended.set(publication.name, { publication, blocked });
  }

  suspended(publication: IndexPublication) {
    return this.#suspended.get(publication.name)?.publication === publication;
  }

  clearSuspension(publication: IndexPublication) {
    if (this.suspended(publication)) this.#suspended.delete(publication.name);
  }

  validatePublication(publication?: IndexPublication, allowPending = false) {
    const pending: IndexPublicationUnavailable[] = [];
    if (!publication) return pending;
    const approvals = new Map<string, string>();
    for (const route of this.#config.routes ?? []) {
      if (route.kind !== "graphql") continue;
      for (const [name, coordinate] of route.fields) {
        if (name !== publication.name) continue;
        const target = publication.bindings.get(coordinate);
        const key = JSON.stringify([name, coordinate]);
        if (!target || target.definition.role === "container") {
          if (this.#fields.has(key)) {
            const removed = new IndexPublicationUnavailable(
              publication,
              "Removed publication " +
                name +
                "." +
                coordinate +
                ". Update the route and restart the host.",
            );
            if (!allowPending) throw removed;
            pending.push(removed);
            continue;
          }
          bindingError("Unknown publication " + name + "." + coordinate + ".");
        }
        const identity = publicationIdentity(
          publication,
          coordinate,
          target.handle && this.#installed(target.handle),
        );
        if (this.#fields.has(key) && this.#fields.get(key) !== identity) {
          const change = new IndexPublicationUnavailable(
            publication,
            "Changed publication " +
              name +
              "." +
              coordinate +
              ". The approved binding changed. Review the plan and restart the host to approve it.",
          );
          if (!allowPending) throw change;
          pending.push(change);
          continue;
        }
        approvals.set(key, identity);
      }
    }
    for (const [coordinate, { definition, handle }] of publication.bindings) {
      if (definition.role !== "data") continue;
      if (!handle || !verifyIndexDigest(handle))
        bindingError(
          "Invalid publication " + publication.name + "." + coordinate + ".",
        );
      if (!this.#installed(handle)) {
        throw new IndexPublicationUnavailable(
          publication,
          "Unresolved or stale publication " +
            publication.name +
            "." +
            coordinate +
            ".",
        );
      }
      this.#validatePolicies(audiencesOf(handle));
      if (definition.audience) this.#validatePolicies([definition.audience]);
    }
    for (const [key, identity] of approvals) this.#fields.set(key, identity);
    if (!pending.length) this.clearSuspension(publication);
    return pending;
  }

  planRouteIssues(installed?: readonly IndexHandle[]) {
    const issues = new Set<string>();
    for (const route of this.#config.routes ?? []) {
      if (route.kind === "graphql") continue;
      installed ??= getInstalledIndexes(this.#services.read);
      for (const id of route.plans) {
        const handle = publicPlan(installed, id);
        if (
          !handle ||
          handle.planDigest !==
            this.#plans.get(JSON.stringify([route.kind, id]))
        ) {
          issues.add(
            "The " +
              route.kind +
              " route for " +
              JSON.stringify(id) +
              " has no matching approval. Restore the approved plan or review the route and restart the host.",
          );
        }
      }
    }
    return issues;
  }

  validateRoutes(publications: readonly IndexPublication[]) {
    const installed = getInstalledIndexes(this.#services.read);
    for (const plan of installed) this.#validatePolicies(audiencesOf(plan));
    for (const publication of publications)
      this.validatePublication(publication);
    const issues = this.planRouteIssues(installed);
    if (issues.size) bindingError([...issues].join(" "));
    for (const route of this.#config.routes ?? []) {
      if (route.kind !== "graphql") continue;
      for (const [name, coordinate] of route.fields) {
        const owners = publications.filter((p) => p.name === name);
        const binding = owners[0]?.bindings.get(coordinate);
        if (
          owners.length !== 1 ||
          !binding ||
          binding.definition.role === "container"
        )
          bindingError("Unknown publication " + name + "." + coordinate + ".");
      }
    }
  }

  start(
    request: Request,
    publications: readonly IndexPublication[],
    deadline?: AbortSignal,
    parent?: IndexRequest,
  ): IndexRequest {
    const { auth, read } = this.#services;
    const principal = getAuthContext(request)?.user;
    const recheckPrincipal = async () => {
      if (principal && auth && !(await auth.isCredentialValid(principal)))
        throw new IndexQueryError("INDEX_DENIED");
    };
    const user = requestCaller(request);
    const subject = user
      ? { address: user.address, ...(user.appKey && { key: user.appKey }) }
      : {};
    const signals = [request.signal];
    if (parent) signals.push(parent.signal);
    if (deadline) signals.push(deadline);
    const signal = mergeIndexSignals(signals);
    const internal = internalRoutes.get(request);
    const route = internal?.indexRoute ?? "typed";
    const maxPageSize = Math.min(
      this.limits.maxPageSize,
      internal?.indexMaxPageSize ?? Infinity,
    );
    const limits = Object.freeze({
      ...this.limits,
      maxPageSize,
      defaultPageSize: Math.min(this.limits.defaultPageSize, maxPageSize),
    });
    const checks: ReleaseCheck[] = [];
    const budgets = new Set([signal]);
    let boundReader: IModelIndexClient | undefined;
    const authorizationRevision = () => {
      const { authorizationRevision: current } = this.#config;
      let revision: string | number | undefined;
      if (current) {
        try {
          revision = runAsCaller(user, () => current(user));
        } catch {
          throw new IndexQueryError("INDEX_UNAVAILABLE");
        }
        if (
          !(typeof revision === "string" && revision.trim()) &&
          !(
            typeof revision === "number" &&
            Number.isSafeInteger(revision) &&
            revision >= 0
          )
        )
          throw new IndexQueryError("INDEX_UNAVAILABLE");
      }
      return JSON.stringify([
        this.#services.authorization.config.policy,
        this.#services.permissions?.revision,
        revision,
      ]);
    };
    let fields = 0;
    const claim = () => {
      if (++fields > this.maxFields) throw new IndexQueryError("INDEX_LIMIT");
    };
    const policy = async (name: string) => {
      const decide = this.#policy(name);
      if (!decide) throw new IndexQueryError("INDEX_UNAVAILABLE");
      return (await runAsCaller(user, () => decide(user))) === true;
    };
    const admits = async (handle: IndexHandle) => {
      if (!runAsCaller(user, () => admitsData(this.#services, user)))
        return false;
      const { admit } = this.#config;
      if (
        admit &&
        (await runAsCaller(user, () => admit(user, handle))) !== true
      )
        return false;
      for (const name of audiencesOf(handle))
        if (!(await policy(name))) return false;
      return true;
    };
    const accepts = async ({
      publication,
      coordinate,
      binding,
    }: FieldRoute) => {
      if (this.#suspended.get(publication.name)?.blocked.has(coordinate))
        return false;
      const { definition, handle } = binding;
      if (definition.role === "container") {
        for (const [name, child] of publication.bindings) {
          if (
            child.definition.role !== "container" &&
            child.definition.container === definition.container &&
            (await accepts({ publication, coordinate: name, binding: child }))
          )
            return true;
        }
        return false;
      }
      if (
        !this.#config.routes?.some(
          (entry) =>
            entry.kind === "graphql" &&
            entry.fields.some(
              ([name, field]) =>
                name === publication.name && field === coordinate,
            ),
        )
      )
        return false;
      const installed = handle && this.#installed(handle);
      if (
        this.#fields.get(JSON.stringify([publication.name, coordinate])) !==
        publicationIdentity(publication, coordinate, installed)
      )
        return false;
      if (definition.role === "constant") return true;
      if (!installed) return false;
      const admitted =
        (await admits(installed)) &&
        (!definition.audience || (await policy(definition.audience)));
      if (!admitted)
        withdrawReaderIndexCursors(
          client({ publication, coordinate, binding }),
          installed,
        );
      return admitted;
    };
    const client = (field?: FieldRoute): IModelIndexClient => {
      const { authorize } = this.#config;
      const binding = JSON.stringify([
        this.#tenant,
        field
          ? [
              field.publication.name,
              field.publication.signatures.get(field.coordinate),
              field.coordinate,
            ]
          : route,
        user?.address,
        user?.appKey,
        user?.chainId,
        user?.networkId,
        user?.via,
        user?.hostSession,
        this.#config.audiences,
        this.#services.authorization.config.policy,
        route,
        maxPageSize,
      ]);
      const access: IndexReadAccess = {
        observeRelease,
        authorizationRevision,
        subject,
        binding,
        admit: async (handle, id) => {
          if (field) {
            const target =
              field.binding.handle && this.#installed(field.binding.handle);
            return (
              !!target && sameId(indexId(target), id) && (await accepts(field))
            );
          }
          if (
            handle.planDigest !==
              this.#plans.get(JSON.stringify([route, id])) ||
            !sameId(indexId(handle), id) ||
            !this.#config.routes?.some(
              (entry) =>
                entry.kind === route &&
                entry.plans.some((plan) => sameId(plan, id)),
            )
          )
            return false;
          const admitted = await admits(handle);
          if (!admitted) withdrawReaderIndexCursors(bound, handle);
          return admitted;
        },
        audience: policy,
        authorize: (id, branch, source, ancestors) =>
          runAsCaller(user, async () => {
            if (
              authorize &&
              (await authorize(user, id, branch, source)) !== true
            )
              return false;
            return authorizeSource(this.#services, user, id, ancestors);
          }),
      };
      const bound = bindModelIndexes(read, access);
      boundReader ??= bound;
      return bound;
    };
    // A different plan can change the catalog while fields are checked.
    // Recheck the proposed payload without replaying application resolvers.
    const checkRelease = (budget: AbortSignal, batch?: ReleaseBatch) => {
      const revision = checks.length ? authorizationRevision() : undefined;
      const current =
        checks.length && boundReader
          ? captureIndexCatalogRevision(boundReader)
          : undefined;
      return verifyRelease(
        budget,
        checks,
        () => {
          // A sibling may finish after this subgraph's own check.
          requireTime(budget);
          return (
            revision === authorizationRevision() && (!current || current())
          );
        },
        recheckPrincipal,
        batch,
      );
    };
    const scope: IndexRequest = {
      cursors: new CursorDelivery(signal, parent?.cursors),
      route,
      signal,
      signalFor: (timeoutMs) => {
        const deadlines =
          fieldDeadlines.get(request) ?? new Map<number, AbortSignal>();
        const existing = deadlines.get(timeoutMs);
        if (existing) return existing;
        const deadline = mergeIndexSignals([signal, indexDeadline(timeoutMs)]);
        deadlines.set(timeoutMs, deadline);
        fieldDeadlines.set(request, deadlines);
        return deadline;
      },
      limits,
      typed: () => {
        if (!this.#config.routes?.some((entry) => entry.kind === route))
          throw new IndexQueryError("INDEX_DENIED");
        claim();
        return client();
      },
      readJob: (jobId) =>
        withinDeadline(signal, () =>
          runAsCaller(user, async () => {
            if (supportsModelIndexes(read))
              return readIndexCallerJob(client(), jobId, signal);
            const job = await read.getJobStatus(jobId, signal);
            if (job.consistencyToken.indexBarrier === undefined) return job;
            const { indexBarrier: _, ...consistencyToken } =
              job.consistencyToken;
            return { ...job, consistencyToken };
          }),
        ),
      combineBarriers: (tokens) =>
        withinDeadline(signal, () =>
          runAsCaller(user, () =>
            combineReadIndexBarriers(read, tokens, subject),
          ),
        ),
      accepts,
      executeField: async (name, coordinate, args) => {
        const publication = publications.find((p) => p.name === name);
        const binding = publication?.bindings.get(coordinate);
        if (!publication || !binding) throw new IndexQueryError("INDEX_DENIED");
        if (binding.definition.role !== "container") claim();
        const field = { publication, coordinate, binding };
        if (!(await accepts(field))) throw new IndexQueryError("INDEX_DENIED");
        switch (binding.definition.role) {
          case "container":
            return {};
          case "constant":
            return binding.definition.constant;
          case "data":
            // A package can load a different Reactor instance. The bound client
            // and its private reader context must stay together on this host.
            return readIndexField(binding, client(field), scope, args);
        }
      },
      beforeRelease: (check, fieldDeadline) => {
        if (fieldDeadline) budgets.add(fieldDeadline);
        checks.push(check);
      },
      release: (batch) => {
        const budget = mergeIndexSignals([...budgets]);
        return withinDeadline(budget, async () => {
          try {
            if (await checkRelease(budget, batch)) return;
            if (!(await checkRelease(budget, batch))) retryIndexRead();
          } catch (error) {
            if (isIndexError(error) && error.code === "INDEX_CURSOR_STALE")
              await scope.cursors.recheckSnapshots();
            throw error;
          }
        });
      },
    };
    setRequestScope(request, scope);
    return scope;
  }
}
