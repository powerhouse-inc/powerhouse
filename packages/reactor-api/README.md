# @powerhousedao/reactor-api

An API server for Powerhouse: GraphQL, document processing and package management.

## Features

- 🚀 Express-based API server with GraphQL support
- 📦 Flexible package management system
- 🔄 Document processing and event handling
- 🔐 Authentication and authorization support
- 📊 Analytics integration
- 🗄️ Database management with PostgreSQL support
- 🔌 Extensible subgraph system

## Installation

```bash
npm install @powerhousedao/reactor-api
```

## Quick Start

```typescript
import { startAPI } from "@powerhousedao/reactor-api";

const api = await startAPI(reactor, {
  port: 3000,
  dbPath: "./data",
  auth: {
    enabled: true,
    admins: ["0x..."],
    users: ["0x..."],
    guests: ["0x..."],
  },
});
```

## Core Components

### API Server

An Express server with GraphQL, authentication middleware and HTTPS.

### Package Manager

Manages document models, subgraphs, and processors through a flexible loading system that supports multiple package sources.

It also finds each package's pieces through its `./pieces` export, the built
`pieces/index.ts` list. It imports only that list, never piece code, reads each
piece's version from the package's `package.json`, and hands the entry paths to
the workflow runtime, which runs them in a forked worker.

### GraphQL Manager

Handles GraphQL operations and subgraph management, and composes the subgraphs into one
supergraph in-process with graphql-tools (served by Apollo Server).

The GraphQL and HTTP layers are decoupled behind `IGatewayAdapter` and `IHttpAdapter`
interfaces, making it straightforward to swap the underlying HTTP framework or GraphQL
engine without touching application logic. See
[ARCHITECTURE.md](ARCHITECTURE.md) for a full
explanation of the interfaces, auth threading pattern, and how to add new adapters.

### Processor Manager

Manages document processors and their lifecycle, including registration and event handling.

## Configuration

The API can be configured with the following options:

```typescript
type Options = {
  express?: Express;
  port?: number;
  dbPath: string;
  client?: PGlite | Pool;
  configFile?: string;
  packages?: string[];
  auth?: {
    enabled: boolean;
    admins: string[];
  };
  https?:
    | {
        keyPath: string;
        certPath: string;
      }
    | boolean;
  packageLoader?: IPackageLoader;
};
```

## Development

```bash
# Install dependencies
npm install

# Build the package
npm run build

# Run tests
npm test

# Run linter
npm run lint
```

## License

AGPL-3.0-only - See [LICENSE](LICENSE) for details.
