import { FreshReads } from "./reads.js";
import { referencedGroupIds } from "@powerhousedao/shared/document-model";
import { isRecord } from "./records.js";
import { withdrawReader } from "./cursors.js";
import { indexDigest } from "document-model";
import type {
  AuthSubject,
  PHDocument,
} from "@powerhousedao/shared/document-model";
import {
  IndexQueryError,
  type IndexDependency,
  type NormalizedIndexQuery,
} from "document-model";
import type { ReactorClientParts } from "../client/internal/parts.js";
import { authSubjectFromSigner } from "../decision/auth-subject.js";
import {
  refusesEveryDomainScope,
  type GroupAudienceRead,
} from "../decision/read-gate.js";
import {
  driveDependency,
  driveMembers,
  traversalLimit,
  type NodeRef,
} from "./drive-membership.js";
import { MembershipEvidence } from "./membership.js";
import type { InstalledIndex } from "./catalog.js";
import { requiredScopes } from "./projection.js";
import { IndexReadSuperseded } from "./cuts.js";
import { sourceVersion } from "./provenance.js";
import type { ModelIndexReadModel } from "./read-model.js";
import type { IndexReadAccess } from "./types.js";

export interface ReaderContext {
  readonly parts: ReactorClientParts;
  readonly store: ModelIndexReadModel;
  readonly access?: IndexReadAccess;
}

export function subjectFor(context: ReaderContext): AuthSubject {
  const { access, parts } = context;
  const subject = access ? access.subject : authSubjectFromSigner(parts.signer);
  if (
    !isRecord(subject) ||
    (access && (typeof access.binding !== "string" || !access.binding)) ||
    (subject.address !== undefined && typeof subject.address !== "string") ||
    (subject.key !== undefined && typeof subject.key !== "string")
  )
    throw new IndexQueryError("INDEX_DENIED");
  return Object.freeze({
    ...(subject.address !== undefined && { address: subject.address }),
    ...(subject.key !== undefined && { key: subject.key }),
  });
}

/** Identifies the reader that started a request, including across asynchronous policy callbacks. */
export class IndexReaderIdentity {
  private readonly binding: string | undefined;
  private readonly local: string | undefined;

  constructor(
    context: ReaderContext,
    readonly subject = subjectFor(context),
  ) {
    this.binding = context.access?.binding;
    this.local = context.access
      ? undefined
      : context.store.policy.local?.session;
  }

  key(plan: InstalledIndex) {
    return indexDigest([
      plan.binding,
      this.subject,
      this.binding ?? null,
      plan.handle.scope === "local" ? (this.local ?? null) : null,
    ]);
  }

  matches(context: ReaderContext, plan?: InstalledIndex) {
    const current = subjectFor(context);
    return (
      context.store.sessionCurrent(current) &&
      this.binding === context.access?.binding &&
      this.subject.key === current.key &&
      this.subject.address === current.address &&
      (plan?.handle.scope !== "local" ||
        !!context.access ||
        this.local === context.store.policy.local?.session)
    );
  }
}

export async function admitted(
  context: ReaderContext,
  subject: AuthSubject,
  plan: InstalledIndex,
) {
  const reader = new IndexReaderIdentity(context, subject);
  const allowed = await checkAdmission(context, subject, plan);
  const current = reader.matches(context, plan);
  if (!allowed || !current) withdrawReader(context.store, reader.key(plan));
  if (!current) throw new IndexQueryError("INDEX_DENIED");
  return allowed;
}

async function checkAdmission(
  context: ReaderContext,
  subject: AuthSubject,
  plan: InstalledIndex,
) {
  const { access, store } = context;
  const { policy } = store;
  const { handle, id } = plan;
  if (!store.sessionCurrent(subject)) return false;
  if (handle.scope === "local" && (access || !policy.local)) return false;
  if (access && (await access.admit(handle, id)) !== true) return false;
  if (policy.allow && (await policy.allow(subject, handle)) !== true)
    return false;
  const audiences = new Set(
    handle.dependencies.flatMap((dep) => dep.audiences ?? []),
  );
  if (handle.access?.audience) audiences.add(handle.access.audience);
  for (const name of audiences) {
    if (access && (await access.audience(name)) !== true) return false;
    if (
      policy.audience
        ? (await policy.audience(subject, name)) !== true
        : !access
    )
      return false;
  }
  return true;
}

function decision(value: boolean) {
  if (typeof value !== "boolean")
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  return value;
}

const documentReads = new WeakMap<
  ReactorClientParts["documentView"],
  FreshReads<PHDocument[]>
>();

type Membership = { drive: string; folders: Set<string>; files: Set<string> };
export class IndexVisibility {
  private readonly documents = new Map<string, PHDocument>();
  readonly conditional = new Set<string>();
  readonly membershipSources = new Set<string>();
  readonly groupAudiences: GroupAudienceRead[] = [];
  private readonly reader: IndexReaderIdentity;
  private readerKey?: string;
  private readonly hostDecisions = new Map<string, Promise<boolean>>();
  private readonly decided = new Map<string, Promise<boolean>>();
  private readonly groups = new Map<string, Membership>();
  private readonly membership: MembershipEvidence;
  constructor(
    readonly context: ReaderContext,
    readonly subject: AuthSubject,
    readonly plan: InstalledIndex,
    readonly query: NormalizedIndexQuery,
    readonly signal: AbortSignal,
  ) {
    this.reader = new IndexReaderIdentity(context, subject);
    this.membership = new MembershipEvidence(
      context.store.database,
      query.branch,
      signal,
    );
  }

  membershipChanges() {
    return this.membership.changes();
  }
  inheritance() {
    return this.membership.inheritance();
  }

  async requireAdmission() {
    this.signal.throwIfAborted();
    if (
      !(await admitted(this.context, this.subject, this.plan)) ||
      !this.reader.matches(this.context, this.plan)
    )
      throw new IndexQueryError("INDEX_DENIED");
    this.context.store.requireReady(this.plan);
  }

  async load(ids: readonly string[]) {
    this.signal.throwIfAborted();
    const pending = [...new Set(ids)].filter((id) => !this.documents.has(id));
    if (!pending.length) return;
    const { documentView } = this.context.parts;
    let reads = documentReads.get(documentView);
    if (!reads) {
      reads = new FreshReads();
      documentReads.set(documentView, reads);
    }
    const { branch } = this.query;
    this.readerKey ??= this.reader.key(this.plan);
    for (let i = 0; i < pending.length; i += 64) {
      const batch = pending.slice(i, i + 64);
      const documents = await reads.read(
        JSON.stringify([this.readerKey, branch, batch]),
        (signal) =>
          documentView.getMany<PHDocument>(
            batch,
            { branch },
            undefined,
            signal,
          ),
        this.signal,
      );
      for (const document of documents)
        this.documents.set(document.header.id, document);
    }
  }

  private hostAllows(id: string, dep: IndexDependency) {
    const key = JSON.stringify([id, dep.alias, dep.documentType, dep.version]);
    let result = this.hostDecisions.get(key);
    if (!result) {
      result = this.checkHost(id, dep);
      this.hostDecisions.set(key, result);
    }
    return result;
  }

  private async checkHost(id: string, dep: IndexDependency) {
    const { access, store } = this.context;
    this.signal.throwIfAborted();
    if (access && !decision(await this.membership.authorize(access, id, dep)))
      return false;
    if (
      store.policy.canRead &&
      !decision(
        await store.policy.canRead(this.subject, id, this.query.branch, dep),
      )
    )
      return false;
    return true;
  }

  async prefetch(
    sources: readonly { documentId: string; dependency: IndexDependency }[],
  ) {
    const ids = new Set<string>();
    for (const { documentId: id, dependency: dep } of sources) {
      const group = this.groups.get(dep.alias);
      if (group && !group.files.has(id)) continue;
      if (
        !this.documents.has(id) &&
        !ids.has(id) &&
        (await this.hostAllows(id, dep))
      )
        ids.add(id);
    }
    if (ids.size) await this.load([...ids]);
  }

  async permits(
    id: string,
    dependency: IndexDependency,
    source: "optional" | "known" | "unresolved" = "optional",
  ) {
    const group = this.groups.get(dependency.alias);
    if (group && !group.files.has(id)) return false;
    const key = JSON.stringify([
      id,
      dependency.alias,
      dependency.documentType,
      dependency.version,
      source,
    ]);
    let decision = this.decided.get(key);
    if (!decision) {
      decision = this.check(id, dependency, source);
      this.decided.set(key, decision);
    }
    return decision;
  }

  permitsDocument(id: string, dep: IndexDependency) {
    return this.check(id, dep);
  }

  private async check(
    id: string,
    dep: IndexDependency,
    source: "optional" | "known" | "unresolved" = "optional",
  ) {
    const { store, parts } = this.context;
    const branch = this.query.branch;
    if (!(await this.hostAllows(id, dep))) return false;
    if (!this.documents.has(id)) await this.load([id]);
    const doc = this.documents.get(id);
    if (!doc) {
      if (source === "optional") return false;
      const removed = await store.database
        .selectFrom("document_purges")
        .select("documentId")
        .where("documentId", "=", id)
        .unionAll(
          store.database
            .selectFrom("DocumentSnapshot")
            .select("documentId")
            .where("documentId", "=", id)
            .where("branch", "=", branch)
            .where("isDeleted", "=", true),
        )
        .limit(1)
        .executeTakeFirst();
      if (removed) return false;
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    }
    const { document, auth } = doc.state;
    if (document.isDeleted) return false;
    if (
      doc.header.branch !== branch ||
      doc.header.documentType !== dep.documentType
    ) {
      if (source === "known") throw new IndexReadSuperseded();
      return false;
    }
    const version = sourceVersion(document);
    if (auth.version) {
      this.conditional.add(id);
      for (const group of referencedGroupIds(auth.grants))
        this.membershipSources.add(group);
    }
    const readable = await parts.readGate.scopePredicate(
      doc,
      this.subject,
      branch,
      this.signal,
      this.groupAudiences,
    );
    if (refusesEveryDomainScope(doc, readable)) return false;
    if (
      !requiredScopes(dep).every(
        (scope) => scope === "header" || readable(scope),
      )
    )
      return false;
    if (version === null) throw new IndexQueryError("INDEX_UNAVAILABLE");
    if (dep.kind !== "operations" && version !== dep.version) {
      if (source === "known") throw new IndexReadSuperseded();
      return false;
    }
    this.membership.grant(id, dep);
    return true;
  }

  async authorizeContainers() {
    const { access } = this.plan.handle;
    if (access?.scope !== "drive") return;
    const groups = new Map<string, Promise<Membership>>();
    const slots = [
      ["", { drive: "driveId", folder: "folderId" }] as const,
      ...Object.entries(access.sources ?? {}),
    ];
    const results = await Promise.allSettled(
      slots.map(async ([alias, slot]) => {
        const drive = this.query.containers[slot.drive];
        const folder = slot.folder
          ? this.query.containers[slot.folder]
          : undefined;
        const key = JSON.stringify([drive, folder]);
        let pending = groups.get(key);
        if (!pending) {
          pending = this.container(drive, folder);
          groups.set(key, pending);
        }
        this.groups.set(alias, await pending);
      }),
    );
    const failures = results.filter((r) => r.status === "rejected");
    if (
      failures.some(
        (r) =>
          r.reason instanceof IndexQueryError &&
          r.reason.code === "INDEX_DENIED",
      )
    )
      throw new IndexQueryError("INDEX_DENIED");
    if (failures.length) throw failures[0].reason;
    for (const dep of this.plan.handle.dependencies)
      if (!this.groups.has(dep.alias))
        this.groups.set(dep.alias, this.groups.get("")!);
  }

  folders(alias: string) {
    return this.groups.get(alias);
  }
  driveIds() {
    return [...new Set([...this.groups.values()].map((group) => group.drive))];
  }

  private async container(
    drive: string,
    folder: string | undefined,
  ): Promise<Membership> {
    await this.load([drive]);
    const document = this.documents.get(drive);
    if (!document) {
      const live = await this.context.store.database
        .selectFrom("WriteIdentity")
        .select("documentId")
        .where("documentId", "=", drive)
        .where("branch", "=", this.query.branch)
        .where("isDeleted", "=", false)
        .executeTakeFirst();
      throw new IndexQueryError(live ? "INDEX_UNAVAILABLE" : "INDEX_DENIED");
    }
    const version = sourceVersion(document.state.document);
    if (!version) throw new IndexQueryError("INDEX_UNAVAILABLE");
    const dep = driveDependency(document.header.documentType, version);
    if (!(await this.check(drive, dep)))
      throw new IndexQueryError("INDEX_DENIED");
    const { members, changed } = await driveMembers(
      this.context.store.database,
      document,
      this.context.parts.drives.nodes,
      this.signal,
    );
    if (changed) this.membership.trackDrive(drive, changed);
    const children = new Map<string | null, NodeRef[]>();
    for (const node of members) {
      const key = node.parentFolder ?? null;
      const list = children.get(key) ?? [];
      list.push(node);
      children.set(key, list);
    }
    const reachable = new Set<string | null>([null]);
    for (const parent of reachable) {
      this.signal.throwIfAborted();
      for (const node of children.get(parent) ?? []) {
        if (node.kind !== "folder" || reachable.has(node.id)) continue;
        if (
          this.context.store.policy.canReadFolder &&
          !decision(
            await this.context.store.policy.canReadFolder(
              this.subject,
              drive,
              this.query.branch,
              node.id,
            ),
          )
        )
          continue;
        reachable.add(node.id);
      }
    }
    if (folder && !reachable.has(folder))
      throw new IndexQueryError("INDEX_DENIED");
    const selected = new Set<string | null>([folder ?? null]);
    const result: Membership = { drive, files: new Set(), folders: new Set() };
    for (const parent of selected) {
      this.signal.throwIfAborted();
      for (const node of children.get(parent) ?? []) {
        if (node.kind === "file") result.files.add(node.id);
        else if (reachable.has(node.id) && node.id !== folder) {
          result.folders.add(node.id);
          if (this.plan.handle.access?.traversal === "descendants")
            selected.add(node.id);
        }
      }
      if (selected.size > traversalLimit)
        throw new IndexQueryError("INDEX_LIMIT");
    }
    return result;
  }
}
