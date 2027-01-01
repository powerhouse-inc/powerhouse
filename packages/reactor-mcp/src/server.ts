import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  IReactorClient,
  IReactorWriteClient,
  ISyncManager,
} from "@powerhousedao/reactor";
import {
  unsignedWriteMessage,
  type UnsignedWriteCaller,
} from "@powerhousedao/shared/clis/unsigned-writes";
import type { AuthSubject } from "@powerhousedao/shared/document-model";
import {
  type CodegenStatusRegistry,
  getCodegenStatusRegistry,
} from "@powerhousedao/shared/processors";
import { reactorAdminTools, type RemoteDriveAllowlist } from "./admin-tools.js";
import {
  HostAccessClient,
  HostAccessGate,
  type McpAccess,
} from "./host-access.js";
import { SubjectScopedClient } from "./subject-client.js";
import { ReactorToolError } from "./tools/errors.js";
import {
  codegenStatusTool,
  reactorTools,
  toMcpTool,
  indexTools,
  type IndexToolRead,
} from "./tools/index.js";

export interface CreateServerOptions {
  indexRead?: IndexToolRead;
  client: IReactorClient;
  /**
   * The write half the reactor tools and the drive tools write through;
   * omitted, the client's. Over HTTP it is the host's caller writes, which
   * sign nothing for the caller, so a write tool is refused with the host's
   * fix, unless the caller delegated a signer to the host for the request.
   */
  write?: IReactorWriteClient;
  syncManager?: ISyncManager;
  /** Who the tools read as; omitted, the client's signer. */
  subject?: AuthSubject;
  /** The host's ACL for the caller, in front of every tool; omitted, none. */
  access?: McpAccess;
  /** The label of the caller's session, for the log of its administration. */
  label?: string;
  /** URLs `addRemoteDrive` may fetch; omitted, the tool is not mounted. */
  remoteDriveUrls?: RemoteDriveAllowlist;
  /** Vetra's codegen status; the process's registry by default. */
  codegenStatus?: CodegenStatusRegistry;
}

export const ReactorMcpInstructions = `MUST BE USED when handling documents or document-models for the Powerhouse/Vetra ecosystem.
There are 5 main concepts to know of: 
- Document Model: A template for creating documents. It defines the schema and allowed operations for a type of document.
- Document: An instance of a document model. It contains actual data following the structure defined by the document model and can be changed using operations.
- Drive: A document of type "powerhouse/document-drive" which represents a collection of documents and folders. To create a document inside a drive, use the "createDocument" tool with the "driveId" parameter — this handles everything atomically. Use "addActions" with "ADD_FILE" only when adding an existing document to a drive.
- Action: A proposed change to a document. It is a JSON object with the action name and input that defines the action to be taken on the document. Should be dispatched by calling the "addActions" tool.
- Operation: A change done to a document. It contains the action object plus additional metadata such as the index of the operation in the document history, the timestamp it was added, the hash of the resulting document data, the number of operations skipped, and the error message if the operation failed. Actions dispatched with "addActions" get converted into an operation.

When planning to add multiple actions to a document, try to reduce the number of "addActions" calls to a minimum by adding multiple actions at once.
"addActions" returns one result per action. When "success" is false, the results with an "error" say which actions were not applied and why.
Use "getCodegenStatus" to check whether this reactor runs a code generator. When it is active, the tool reports generation results for the documents it watches.
Unless the user specifies otherwise, and a drive with slug "vetra" is available, create new documents inside it by passing its ID as the "driveId" parameter to "createDocument".

Examples:
<example>Context: User needs to create a new document model for their application. user: 'I need to create a user profile document model with fields for name, email, and preferences' assistant: 'I'll use the reactor-mcp-server to help you create this document model.' <commentary>Since the user is requesting document model creation, use the reactor-mcp-document-expert agent to ensure proper reactor-mcp tool usage.</commentary></example> <example>Context: User is building a content management system and needs create documents for certain types of document models. user: 'Can you help me create example documents for blog posts and categories document models?' assistant: 'Let me use the reactor-mcp-server to create these documents using the appropriate reactor-mcp tool calls.' <commentary>Document model creation requires the reactor-mcp-server tool calls to ensure compliance.</commentary></example>
<example>Context: User needs to create a new document instance of a given document model. user: 'I need to create a demo user profile document' assistant: 'I'll use the reactor-mcp-server to help you create this document with example values.' <commentary>Since the user is requesting document model creation, use the reactor-mcp-document-expert agent to ensure proper reactor-mcp tool usage.</commentary></example> <example>Context: User is building a content management system and needs create documents for certain types of document models. user: 'Can you help me create example documents for blog posts and categories document models?' assistant: 'Let me use the reactor-mcp-server to create these documents using the appropriate reactor-mcp tool calls.' <commentary>Document creation requires the reactor-mcp-server tool calls to ensure compliance.</commentary></example>
`;

/** The refused write `error` is or wraps, matched by name across bundles. */
function unsignedWriteOf(
  error: unknown,
): { kind?: string; actionType?: string } | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (current instanceof Error && current.name === "UnsignedWriteError") {
      return current as { kind?: string; actionType?: string };
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * `tool`, a write of which this host refuses because nobody signed it for
 * its caller told as the host's refusal: cause, caller and fix.
 */
function refusingUnsignedWrites<T extends { name: string }>(
  tool: T,
  caller: UnsignedWriteCaller,
): T {
  const { execute } = tool as unknown as {
    execute: (args: unknown, ctx: unknown) => Promise<unknown>;
  };
  return {
    ...tool,
    execute: async (args: unknown, ctx: unknown) => {
      try {
        return await execute(args, ctx);
      } catch (error) {
        const refused = unsignedWriteOf(error);
        if (!refused) throw error;
        throw new ReactorToolError(
          "UNSIGNED_WRITE",
          unsignedWriteMessage({
            reason:
              refused.kind === "no-identity" ? "no-identity" : "mcp-http-write",
            field: tool.name,
            caller,
            actions: refused.actionType ? [refused.actionType] : [],
          }),
          { cause: error },
        );
      }
    },
  };
}

export function createServer(options: CreateServerOptions): Promise<McpServer> {
  const {
    client,
    syncManager,
    subject,
    access,
    remoteDriveUrls,
    label,
    indexRead,
  } = options;
  const codegenStatus = options.codegenStatus ?? getCodegenStatusRegistry();
  const server = new McpServer(
    {
      name: "reactor-mcp-server",
      version: "1.0.0",
      description: ReactorMcpInstructions,
    },
    {
      capabilities: {
        tools: {},
        resources: {
          subscribe: true,
          listChanged: true,
        },
        prompts: {
          listChanged: true,
        },
      },
    },
  );

  server.registerResource(
    "instructions",
    "reactor://instructions",
    {
      title: "Instructions",
      description: "General instructions on how to use the tools of this MCP",
      mimeType: "text/plain",
    },
    (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: ReactorMcpInstructions,
        },
      ],
    }),
  );

  const scoped = new SubjectScopedClient(client, subject, options.write);
  const gate = access && new HostAccessGate(access, client);
  const userContext = {
    client: gate ? new HostAccessClient(scoped, gate) : scoped,
  };
  // The drive tools read as the host and ask the gate themselves; they write
  // through the same write half as every other tool.
  const adminContext = {
    client: new SubjectScopedClient(client, undefined, options.write),
  };
  const caller = subject?.address
    ? { address: subject.address, ...(label ? { label } : {}) }
    : null;
  const tools = [
    ...(indexRead
      ? indexTools.map((tool) => toMcpTool(tool, { client: indexRead }))
      : []),
    ...[
      ...reactorTools({ codegenStatus }),
      codegenStatusTool(codegenStatus),
    ].map((tool) =>
      toMcpTool(refusingUnsignedWrites(tool, caller), userContext),
    ),
    ...reactorAdminTools({
      syncManager,
      remoteDriveUrls,
      subject,
      gate,
      caller: { address: subject?.address, label },
    }).map((tool) =>
      toMcpTool(refusingUnsignedWrites(tool, caller), adminContext),
    ),
  ];
  for (const { name, callback, ...config } of tools) {
    // The records carry zod shapes the SDK accepts; its overloads cannot infer them.
    server.registerTool(name, config as any, callback as any);
  }

  return Promise.resolve(server);
}
