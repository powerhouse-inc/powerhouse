import type { IReactorReadClient } from "@powerhousedao/reactor";
import type { GraphQLCaller } from "../types.js";
import { IndexQueryError } from "document-model";
import {
  AuthorizationPolicy,
  readableFromSnapshots,
  type IAuthorizationService,
} from "../../services/authorization.service.js";
import { createCanonicalDocumentIdResolver } from "../../services/canonical-document-id.js";
import type { DocumentPermissionService } from "../../services/document-permission.service.js";
import { isHostSessionUser } from "../../services/host-session-scope.js";

export type IndexPermissions = {
  readonly authorization: IAuthorizationService;
  readonly permissions?: DocumentPermissionService;
  readonly read: IReactorReadClient;
};

export function admitsData(
  { authorization }: IndexPermissions,
  user?: GraphQLCaller,
): boolean {
  if (user?.via === "host-session" && !isHostSessionUser(user)) return false;
  switch (authorization.config.policy) {
    case AuthorizationPolicy.OPEN:
    case AuthorizationPolicy.DOCUMENT_PERMISSIONS:
      return true;
    case AuthorizationPolicy.ADMIN_ONLY:
      return (
        !!user &&
        !isHostSessionUser(user) &&
        authorization.isOperator(user.address)
      );
    default:
      return false;
  }
}

export async function authorizeSource(
  services: IndexPermissions,
  user: GraphQLCaller | undefined,
  id: string,
  ancestors: () => Promise<readonly string[]>,
): Promise<boolean> {
  const { authorization, permissions, read } = services;
  if (!admitsData(services, user)) return false;
  if (authorization.config.policy !== AuthorizationPolicy.DOCUMENT_PERMISSIONS)
    return true;
  if (
    user &&
    !isHostSessionUser(user) &&
    authorization.isOperator(user.address)
  )
    return true;
  if (!permissions) throw new IndexQueryError("INDEX_UNAVAILABLE");
  const canonical = await createCanonicalDocumentIdResolver({ read })(id);
  const address = user?.address;
  if (canonical !== id) return false;
  if (typeof ancestors !== "function")
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const ids = [id, ...(await ancestors())];
  const permissionsById = await permissions.loadPermissionSnapshots(ids);
  if (
    ids.length !== permissionsById.size ||
    ids.some((key) => permissionsById.get(key)?.documentId !== key)
  )
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  if (authorization.canReadFromSnapshots)
    return authorization.canReadFromSnapshots(
      canonical,
      permissionsById,
      address,
    );
  return (
    readableFromSnapshots(canonical, permissionsById, address) &&
    authorization.canRead(canonical, address)
  );
}
