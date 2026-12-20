/**
 * The operation errors of version 1 of powerhouse/connection.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const ReservedConnectorError = ph.error("ReservedConnectorError", {
  code: "RESERVED_CONNECTOR",
  description:
    "The reserved reactor connector id goes only with authType REACTOR, and REACTOR only with it.",
});

export const InvalidReactorConfigError = ph.error("InvalidReactorConfigError", {
  code: "INVALID_REACTOR_CONFIG",
  description:
    "A REACTOR connection's config is not a valid ReactorConnectionConfig.",
});

export const InvalidReactorConfigValueError = ph.error(
  "InvalidReactorConfigValueError",
  {
    code: "INVALID_REACTOR_CONFIG_VALUE",
    description: "The field would leave a REACTOR connection's config invalid.",
  },
);

export const InvalidReactorConfigRemovalError = ph.error(
  "InvalidReactorConfigRemovalError",
  {
    code: "INVALID_REACTOR_CONFIG_REMOVAL",
    description:
      "The removal would leave a REACTOR connection's config invalid.",
  },
);

export const ReactorSecretRefError = ph.error("ReactorSecretRefError", {
  code: "REACTOR_SECRET_REF",
  description: "A REACTOR connection holds no secrets.",
});

export const SecretRefNotFoundError = ph.error("SecretRefNotFoundError", {
  code: "SECRET_REF_NOT_FOUND",
  description: "No secret ref exists with the given id.",
});
