---
title: Install packages at runtime
description: Load a package's document models into a running Switchboard with the `installPackage` mutation of the `packages` subgraph, and list and remove them. Read it to add document models to a Switchboard without a restart.
---

# Install packages at runtime

The `packages` subgraph at `/graphql/packages` loads the document models of a published package into a running Switchboard. Switchboard then serves the new document types, and adds their subgraphs shortly after, with no restart.

Switchboard serves the subgraph when it has a package registry: `PH_REGISTRY_URL`, or else `packageRegistryUrl` in `powerhouse.config.json`, which `ph init` sets to `https://registry.vetra.io`. See [`powerhouse.config.json` reference](../01-get-started/09-powerhouse-config.md).

## Install a package

```graphql
mutation Install($name: String!) {
  Packages {
    installPackage(name: $name) {
      package {
        name
        registryUrl
        documentTypes
      }
      documentModelsLoaded
    }
  }
}
```

With the variables `{ "name": "@acme/invoicing" }`, Switchboard loads the package's document models from the registry and registers them. `documentTypes` lists the types they add, and `documentModelsLoaded` counts them. Switchboard then adds a subgraph for each document model, shortly after the mutation returns. See [Document model subgraphs](03-document-model-subgraphs.md).

- `registryUrl` is recorded on the package. Switchboard always loads the package from its own registry.
- A package that is already installed fails with `Package <name> is already installed`.

Switchboard keeps the list of packages it installed this way in memory. After a restart, it no longer loads them. To keep a package for good, add it to the project with `ph install`, and restart Switchboard. See [Build and publish a package](../01-get-started/08-build-and-publish.md).

## List installed packages

```graphql
query Installed {
  Packages {
    installedPackages {
      name
      installedAt
      documentTypes
    }
  }
}
```

`installedPackage(name: "<name>")` returns one package, or `null`. `version` is `null` for a package installed this way.

## Remove a package

```graphql
mutation Uninstall {
  Packages {
    uninstallPackage(name: "@acme/invoicing")
  }
}
```

It returns `true` once Switchboard has unregistered the package's document models, and `false` when the package isn't installed. Switchboard removes the models' subgraphs shortly after.

## Who may install

Only a signed-in operator can install or remove packages, even under the `OPEN` policy. Installing a package runs its code on the host. Switchboard recognizes addresses in `ADMINS` and operators the launcher names through `PH_OPERATOR`. Host sessions cannot administer packages.

For other callers, `installPackage` and `uninstallPackage` fail with `Admin access required`. The two queries stay open. If you can't sign in as an operator, use `ph install` and restart Switchboard. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).
