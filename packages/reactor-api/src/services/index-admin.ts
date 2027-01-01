import {
  createIndexAdmin,
  type IDocumentView,
  type IndexAdmin,
  type IndexAdminPermission,
} from "@powerhousedao/reactor";
import type { IndexId } from "document-model";
import {
  isConfiguredOperator,
  type AuthorizationConfig,
} from "./authorization.service.js";
import { currentHostSession } from "./host-session-scope.js";

export interface IndexOperatorContext {
  readonly address: string;
  readonly tenant: string;
  readonly authorization: Pick<AuthorizationConfig, "admins" | "operators">;
  permits(
    action: IndexAdminPermission,
    id: IndexId,
    digest: string,
  ): boolean | Promise<boolean>;
}

export function indexAdminForOperator(
  view: IDocumentView,
  current: () => IndexOperatorContext | undefined,
): IndexAdmin {
  return createIndexAdmin(view, () => {
    const actor = current();
    if (!actor) return;
    return {
      actor: actor.address.toLowerCase(),
      kind: "operator",
      tenant: actor.tenant,
      listedAdmin: isConfiguredOperator(actor.authorization, actor.address),
      hostSession: !!currentHostSession(),
      permits: (action, id, digest) => actor.permits(action, id, digest),
    };
  });
}
