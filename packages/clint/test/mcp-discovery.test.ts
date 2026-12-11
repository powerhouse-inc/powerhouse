// @ts-nocheck — NOTE(port): the ph-clint repo never typechecked its test suite
// (jest ran transpile-only); this file carries pre-existing type drift. Runtime
// assertions are unchanged. Tighten opportunistically when touching the file.
import { describe, it, expect, beforeEach } from "vitest";
import {
  discoverMcpTools,
  disconnectAllMcp,
} from "../src/integrations/mastra/mcp.js";
import type {
  ServiceInstanceStatus,
  ServiceManager,
} from "../src/core/types.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal ServiceManager mock that returns a fixed list of instances. */
function mockServices(instances: ServiceInstanceStatus[]): ServiceManager {
  return {
    list: () => instances,
    start: async () => "",
    stop: async () => {},
    getDefinition: () => undefined,
    logs: () => "",
    watchLogs: () => () => {},
    scanProjects: () => [],
    purgeStoppedInstances: () => {},
  };
}

/** Creates a ready service instance with an MCP endpoint. */
function readyInstance(opts: {
  serviceId: string;
  instanceId: string;
  mcpUrl: string;
}): ServiceInstanceStatus {
  return {
    serviceId: opts.serviceId,
    instanceId: opts.instanceId,
    name: "Test Service",
    status: "ready",
    pid: 1234,
    endpoints: { "mcp-server": opts.mcpUrl },
    endpointTypes: { "mcp-server": "api-mcp" },
  };
}

/** Tracks connect/disconnect/listTools calls on fake MCPClient instances. */
interface FakeClient {
  id: string;
  disconnected: boolean;
  listToolsCalls: number;
  tools: Record<string, unknown>;
}

const createdClients: FakeClient[] = [];

function FakeMCPClient(config: {
  id: string;
  servers: Record<string, { url: URL }>;
}) {
  const fake: FakeClient = {
    id: config.id,
    disconnected: false,
    listToolsCalls: 0,
    tools: {},
  };

  // Name tools using the server key convention Mastra uses: `{serverKey}_{toolName}`
  const serverKey = Object.keys(config.servers)[0];
  fake.tools = {
    [`${serverKey}_getDrives`]: { execute: () => {} },
    [`${serverKey}_getDocument`]: { execute: () => {} },
  };

  createdClients.push(fake);

  return {
    listTools: async () => {
      fake.listToolsCalls++;
      if (fake.disconnected) throw new Error("Client disconnected");
      return fake.tools;
    },
    disconnect: async () => {
      fake.disconnected = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(async () => {
  createdClients.length = 0;
  await disconnectAllMcp();
});

describe("discoverMcpTools", () => {
  it("discovers tools from a running service with api-mcp endpoint", async () => {
    const services = mockServices([
      readyInstance({
        serviceId: "reactor-project",
        instanceId: "reactor-project:abc123",
        mcpUrl: "http://localhost:4001/mcp",
      }),
    ]);

    const tools = await discoverMcpTools(services, undefined, FakeMCPClient);

    expect(Object.keys(tools).sort()).toEqual([
      "reactor-project-mcp__getDocument",
      "reactor-project-mcp__getDrives",
    ]);
    expect(createdClients).toHaveLength(1);
  });

  it("sends each request the bearer it is given, minted per request", async () => {
    const configs = [];
    function CapturingMCPClient(config) {
      configs.push(config);
      return FakeMCPClient(config);
    }
    const services = mockServices([
      readyInstance({
        serviceId: "reactor-project",
        instanceId: "reactor-project:abc123",
        mcpUrl: "http://localhost:4001/mcp",
      }),
    ]);
    let minted = 0;
    const asked = [];
    await discoverMcpTools(services, undefined, CapturingMCPClient, (ep) => {
      asked.push(ep);
      return Promise.resolve(++minted === 1 ? "agent-token" : undefined);
    });
    const server = configs[0].servers["reactor-project"];
    const sent = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (_url, init) => {
      sent.push(new Headers(init?.headers).get("authorization"));
      return Promise.resolve(new Response("{}"));
    };
    try {
      await server.fetch("http://localhost:4001/mcp", { method: "POST" });
      await server.fetch("http://localhost:4001/mcp", { method: "POST" });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(sent).toEqual(["Bearer agent-token", null]);
    // It names the host the request goes to (F3g).
    expect(asked[0]).toEqual({
      url: "http://localhost:4001/mcp",
      serviceId: "reactor-project",
      aud: "localhost:4001",
    });
  });

  it("returns empty when no services are ready", async () => {
    const services = mockServices([
      {
        serviceId: "reactor-project",
        instanceId: "reactor-project:abc123",
        name: "Test",
        status: "stopped",
        endpoints: { "mcp-server": "http://localhost:4001/mcp" },
        endpointTypes: { "mcp-server": "api-mcp" },
      },
    ]);

    const tools = await discoverMcpTools(services, undefined, FakeMCPClient);
    expect(tools).toEqual({});
    expect(createdClients).toHaveLength(0);
  });

  it("reuses cached client for same URL and same instanceId", async () => {
    const services = mockServices([
      readyInstance({
        serviceId: "reactor-project",
        instanceId: "reactor-project:abc123",
        mcpUrl: "http://localhost:4001/mcp",
      }),
    ]);

    await discoverMcpTools(services, undefined, FakeMCPClient);
    await discoverMcpTools(services, undefined, FakeMCPClient);

    // Only one client created, but listTools called twice
    expect(createdClients).toHaveLength(1);
    expect(createdClients[0].listToolsCalls).toBe(2);
  });

  it("invalidates cached client when instanceId changes for same URL", async () => {
    // First call: instance A
    const servicesA = mockServices([
      readyInstance({
        serviceId: "reactor-project",
        instanceId: "reactor-project:aaa111",
        mcpUrl: "http://localhost:4001/mcp",
      }),
    ]);
    await discoverMcpTools(servicesA, undefined, FakeMCPClient);
    expect(createdClients).toHaveLength(1);
    const clientA = createdClients[0];

    // Second call: instance B at the same URL (service was stopped and restarted)
    const servicesB = mockServices([
      readyInstance({
        serviceId: "reactor-project",
        instanceId: "reactor-project:bbb222",
        mcpUrl: "http://localhost:4001/mcp",
      }),
    ]);
    const tools = await discoverMcpTools(servicesB, undefined, FakeMCPClient);

    // Old client disconnected, new one created
    expect(clientA.disconnected).toBe(true);
    expect(createdClients).toHaveLength(2);
    const clientB = createdClients[1];
    expect(clientB.disconnected).toBe(false);
    expect(clientB.listToolsCalls).toBe(1);

    // Tools still work
    expect(Object.keys(tools).length).toBe(2);
  });

  it("disconnects client when URL disappears from active services", async () => {
    const services = mockServices([
      readyInstance({
        serviceId: "reactor-project",
        instanceId: "reactor-project:abc123",
        mcpUrl: "http://localhost:4001/mcp",
      }),
    ]);
    await discoverMcpTools(services, undefined, FakeMCPClient);
    expect(createdClients).toHaveLength(1);

    // All services stopped
    const emptyServices = mockServices([]);
    await discoverMcpTools(emptyServices, undefined, FakeMCPClient);

    expect(createdClients[0].disconnected).toBe(true);
  });

  it("runs the reactor tools here with a signer, and takes only the host's own tools from the endpoint", async () => {
    function HostToolsClient(config: { servers: Record<string, unknown> }) {
      const serverKey = Object.keys(config.servers)[0];
      return {
        listTools: async () => ({
          [`${serverKey}_getDocument`]: { from: "endpoint" },
          [`${serverKey}_getCodegenStatus`]: { from: "endpoint" },
        }),
        disconnect: async () => {},
      };
    }
    const services = mockServices([
      readyInstance({
        serviceId: "reactor-project",
        instanceId: "reactor-project:abc123",
        mcpUrl: "http://localhost:4001/mcp",
      }),
    ]);
    const signer = { user: { address: "0xagent" } };
    const tools = await discoverMcpTools(
      services,
      undefined,
      HostToolsClient,
      undefined,
      { signer: async () => signer },
    );

    expect(tools["reactor-project-mcp__getCodegenStatus"]).toEqual({
      from: "endpoint",
    });
    expect(tools["reactor-project-mcp__getDocument"]).not.toEqual({
      from: "endpoint",
    });
    expect(Object.keys(tools)).toEqual(
      expect.arrayContaining([
        "reactor-project-mcp__createDocument",
        "reactor-project-mcp__addActions",
        "reactor-project-mcp__deleteDocument",
      ]),
    );
  });

  it("needs no MCPClient for the tools it runs here", async () => {
    const services = mockServices([
      readyInstance({
        serviceId: "reactor-project",
        instanceId: "reactor-project:abc123",
        mcpUrl: "http://localhost:4001/mcp",
      }),
    ]);
    const tools = await discoverMcpTools(
      services,
      undefined,
      undefined,
      undefined,
      {
        signer: async () => ({ user: { address: "0xagent" } }),
      },
    );
    expect(Object.keys(tools)).toContain("reactor-project-mcp__getDocument");
    expect(createdClients).toHaveLength(0);
  });
});
