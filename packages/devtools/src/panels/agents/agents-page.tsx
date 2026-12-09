import { useId, useState } from "react";
import { Code } from "../../components/code.js";
import { CopyButton, CopyCommand } from "../../components/copy-button.js";
import { Skeleton } from "../../components/loading.js";
import { Section, Sections, Subsection } from "../../components/section.js";
import { Segmented } from "../../components/segmented.js";
import { StatusDot, Tag } from "../../components/status.js";
import { Mono, Muted } from "../../components/text.js";
import { tabPanelProps } from "../../components/tabs.js";
import { ApiUnavailable } from "../../shell/api-unavailable.js";
import { useDevtoolsInfo } from "../../shell/use-info.js";
import { REACH_TAG } from "../overview/services-section.js";
import { useReach } from "../overview/use-reach.js";

/** The `reactor-mcp` entry `ph init` writes for each agent: `.mcp.json`,
 * `.cursor/mcp.json` and `.gemini/settings.json`. */
const AGENTS = [
  {
    id: "claude",
    title: "Claude Code",
    file: ".mcp.json",
    command: "claude mcp add --scope project reactor-mcp -- node --run mcp",
    server: { type: "stdio", command: "node", args: ["--run", "mcp"] },
  },
  {
    id: "cursor",
    title: "Cursor",
    file: ".cursor/mcp.json",
    // Cursor's CLI has no command that adds a server.
    command: null,
    server: {
      type: "stdio",
      command: "node",
      args: [
        "${workspaceFolder}/node_modules/@powerhousedao/ph-cli/dist/cli.mjs",
        "mcp",
        "--project-dir",
        "${workspaceFolder}",
      ],
    },
  },
  {
    id: "gemini",
    title: "Gemini CLI",
    file: ".gemini/settings.json",
    command: "gemini mcp add reactor-mcp node -- --run mcp",
    server: { command: "node", args: ["--run", "mcp"] },
  },
] as const;

type AgentId = (typeof AGENTS)[number]["id"];

/** Where the dev server serves MCP over HTTP: undefined while DevTools does
 * not know, null when the run serves none. */
function HttpEndpoint({ url }: { url: string | null | undefined }) {
  const reach = useReach(url);
  const status = REACH_TAG[url === null ? "off" : reach];
  return (
    <div>
      <div
        data-testid="ph-agents-http"
        data-reach={
          url === null ? "off" : url === undefined ? undefined : reach
        }
        className="flex min-h-9 min-w-0 items-center gap-2.5 rounded-md bg-foreground/[0.035] py-1.5 pr-1.5 pl-3 text-[12px]"
      >
        {url === undefined ? (
          <Skeleton className="w-48 max-w-full" />
        ) : (
          <>
            <Tag tone={status.tone}>
              <StatusDot tone={status.tone} className="size-1.5" />
              {status.label}
            </Tag>
            {url === null ? (
              <Muted>—</Muted>
            ) : (
              <>
                <Mono title={url} className="min-w-0 truncate text-[12px]">
                  {url}
                </Mono>
                <span className="ml-auto flex">
                  <CopyButton text={url} />
                </span>
              </>
            )}
          </>
        )}
      </div>
      {url && (
        <p className="mt-1.5 text-[12px] text-muted-foreground">
          Any MCP client can use this address while this dev server runs.
        </p>
      )}
    </div>
  );
}

export function AgentsPage() {
  const result = useDevtoolsInfo();
  const [selected, setSelected] = useState<AgentId>("claude");
  const agent = AGENTS.find((a) => a.id === selected) ?? AGENTS[0];
  const panelId = useId();
  const config = JSON.stringify(
    { mcpServers: { "reactor-mcp": agent.server } },
    null,
    2,
  );
  return (
    <Sections data-testid="ph-agents">
      <Section
        title="Connect an agent"
        data-testid="ph-agents-connect"
        data-agent={agent.id}
        tabs={
          <Segmented
            mode={{ kind: "tabs", panelId }}
            label="Agent"
            items={AGENTS.map((a) => ({
              id: a.id,
              label: a.title,
              data: { "data-agent": a.id },
            }))}
            value={selected}
            onChange={setSelected}
          />
        }
      >
        <div
          {...tabPanelProps(panelId, selected)}
          className="grid min-w-0 grid-cols-1 items-start gap-x-6 gap-y-4 @3xl/main:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
        >
          <div className="flex min-w-0 flex-col gap-4">
            {agent.command && (
              <Subsection title="Command">
                <CopyCommand command={agent.command} className="min-w-0" />
              </Subsection>
            )}
            <Subsection title="Over HTTP">
              {result.state === "unavailable" ? (
                <ApiUnavailable
                  compact
                  data-testid="ph-agents-unavailable"
                  code={result.code}
                  message={result.message}
                />
              ) : (
                <HttpEndpoint
                  url={
                    result.state === "ready" ? result.info.mcp.url : undefined
                  }
                />
              )}
            </Subsection>
          </div>
          <Subsection
            title={
              <>
                File <Mono className="font-normal">{agent.file}</Mono>
              </>
            }
          >
            <div className="relative min-w-0">
              <Code lang="json">{config}</Code>
              <div className="absolute top-1 right-1">
                <CopyButton text={config} />
              </div>
            </div>
          </Subsection>
        </div>
      </Section>
    </Sections>
  );
}
