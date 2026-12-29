import { describe, expect, it, vi } from "vitest";
import {
  installPackage,
  uninstallPackage,
} from "../src/graphql/packages/resolvers.js";
import type { Context } from "../src/graphql/types.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
} from "../src/services/authorization.service.js";
import type { DocumentPermissionService } from "../src/services/document-permission.service.js";
import { OperatorSet } from "../src/services/operator-set.js";
import type { PackageManagementService } from "../src/services/package-management.service.js";

const ADMIN = "0xabcdef1111111111111111111111111111111111";
const MIXED_CASE_ADMIN = "0xABCdef1111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";

function host() {
  const service = {
    installPackage: vi.fn(() =>
      Promise.resolve({
        package: {
          name: "pkg",
          registryUrl: "https://registry.test",
          installedAt: new Date(0),
          documentTypes: [],
        },
        documentModelsLoaded: 0,
      }),
    ),
    uninstallPackage: vi.fn(() => Promise.resolve(true)),
  };
  return {
    ...service,
    service: service as unknown as PackageManagementService,
  };
}

const as = (address?: string) =>
  ({ user: address ? { address } : undefined }) as unknown as Context;

describe("who may install and remove packages", () => {
  const policies = [
    AuthorizationPolicy.OPEN,
    AuthorizationPolicy.ADMIN_ONLY,
    AuthorizationPolicy.DOCUMENT_PERMISSIONS,
  ];
  const authorization = (policy: AuthorizationPolicy, admins = [ADMIN]) =>
    createAuthorizationService(
      { admins, defaultProtection: false, policy },
      {} as DocumentPermissionService,
      () => Promise.resolve([]),
    );

  describe.each(policies)("under %s", (policy) => {
    it.each([
      ["an anonymous caller", undefined],
      ["a caller who isn't an admin", OTHER],
    ])("refuses %s", async (_who, address) => {
      const h = host();
      const auth = authorization(policy);

      await expect(
        installPackage(h.service, auth, { name: "pkg" }, as(address)),
      ).rejects.toThrow("Admin access required");
      await expect(
        uninstallPackage(h.service, auth, { name: "pkg" }, as(address)),
      ).rejects.toThrow("Admin access required");
      expect(h.installPackage).not.toHaveBeenCalled();
      expect(h.uninstallPackage).not.toHaveBeenCalled();
    });

    it.each([
      [ADMIN, MIXED_CASE_ADMIN],
      [MIXED_CASE_ADMIN, ADMIN],
    ])("serves the listed admin %s as %s", async (listed, address) => {
      const h = host();
      const auth = authorization(policy, [listed]);
      const caller = as(address);

      await installPackage(h.service, auth, { name: "pkg" }, caller);
      await uninstallPackage(h.service, auth, { name: "pkg" }, caller);
      expect(h.installPackage).toHaveBeenCalledOnce();
      expect(h.uninstallPackage).toHaveBeenCalledOnce();
    });
  });

  it("allows the operator named by the launcher under OPEN", async () => {
    const h = host();
    const auth = createAuthorizationService({
      admins: [],
      operators: new OperatorSet({
        admins: [],
        source: { osUser: false, addresses: [OTHER] },
      }),
      defaultProtection: false,
      policy: AuthorizationPolicy.OPEN,
    });
    await installPackage(h.service, auth, { name: "pkg" }, as(OTHER));
    await uninstallPackage(h.service, auth, { name: "pkg" }, as(OTHER));
    expect(h.installPackage).toHaveBeenCalledOnce();
    expect(h.uninstallPackage).toHaveBeenCalledOnce();
  });

  it("refuses package installation on a host without operators", async () => {
    const h = host();
    const auth = authorization(AuthorizationPolicy.OPEN, []);

    await expect(
      installPackage(h.service, auth, { name: "pkg" }, as(OTHER)),
    ).rejects.toThrow("Admin access required");
    expect(h.installPackage).not.toHaveBeenCalled();
  });
});
