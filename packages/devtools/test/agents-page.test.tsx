// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY } from "../src/registry.js";
import {
  projectServer,
  renderDevtools,
  serveProject,
} from "./project.fixture.js";
import { stackInfo } from "./stack.fixture.js";
import { clearStorage } from "./storage.fixture.js";

const MCP_URL = "http://localhost:4002/mcp";

function serve(mcp: string | null) {
  clearStorage();
  serveProject(projectServer({ info: stackInfo({ mcp: { url: mcp } }) }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

const agentTab = (id: string) =>
  screen
    .getAllByRole("tab")
    .find((tab) => tab.getAttribute("data-agent") === id)!;
const connect = () => screen.getByTestId("ph-agents-connect");

describe("Agents", () => {
  it("has its own page beside Overview, and Overview no longer shows it", async () => {
    serve(MCP_URL);
    renderDevtools("overview", undefined, undefined, REGISTRY);
    await waitFor(() =>
      expect(screen.getByTestId("ph-overview").getAttribute("data-state")).toBe(
        "ready",
      ),
    );
    expect(screen.queryByText("Connect an agent")).toBeNull();

    fireEvent.click(document.querySelector('nav [data-panel="agents"]')!);

    expect(screen.getByTestId("ph-panel").getAttribute("data-panel")).toBe(
      "agents",
    );
    expect(connect().getAttribute("data-agent")).toBe("claude");
  });

  it("shows each agent's command and file", () => {
    serve(MCP_URL);
    renderDevtools("agents", undefined, undefined, REGISTRY);

    expect(screen.getByTestId("ph-command").textContent).toContain(
      "claude mcp add --scope project reactor-mcp -- node --run mcp",
    );
    expect(screen.getByText("Command", { selector: "h4" })).toBeTruthy();
    expect(connect().textContent).toContain("File .mcp.json");

    fireEvent.click(agentTab("cursor"));
    expect(connect().getAttribute("data-agent")).toBe("cursor");
    expect(screen.queryByTestId("ph-command")).toBeNull();
    expect(screen.queryByText("Command", { selector: "h4" })).toBeNull();
    expect(connect().textContent).toContain("File .cursor/mcp.json");
    expect(connect().querySelector("pre")!.textContent).toContain(
      "${workspaceFolder}/node_modules/@powerhousedao/ph-cli/dist/cli.mjs",
    );

    fireEvent.click(agentTab("gemini"));
    expect(screen.getByTestId("ph-command").textContent).toContain(
      "gemini mcp add reactor-mcp node -- --run mcp",
    );
    expect(connect().textContent).toContain("File .gemini/settings.json");
  });

  it("shows where the dev server serves MCP over HTTP", async () => {
    serve(MCP_URL);
    renderDevtools("agents", undefined, undefined, REGISTRY);

    await waitFor(() =>
      expect(screen.getByTestId("ph-agents-http").textContent).toContain(
        MCP_URL,
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByTestId("ph-agents-http").getAttribute("data-reach"),
      ).toBe("up"),
    );
    expect(
      screen.getByText(/Any MCP client can use this address/),
    ).toBeTruthy();
  });

  it("says so when the dev server serves no MCP over HTTP", async () => {
    serve(null);
    renderDevtools("agents", undefined, undefined, REGISTRY);

    await waitFor(() =>
      expect(
        screen.getByTestId("ph-agents-http").getAttribute("data-reach"),
      ).toBe("off"),
    );
    expect(screen.getByTestId("ph-agents-http").textContent).toContain(
      "Not running",
    );
    expect(
      screen.queryByText(/Any MCP client can use this address/),
    ).toBeNull();
  });

  it("explains an unreachable dev server and keeps the setup", async () => {
    clearStorage();
    serveProject(
      projectServer({
        info: stackInfo({ mcp: { url: MCP_URL } }),
        failure: {
          code: "bad_token",
          message: "Missing or wrong x-ph-devtools-token.",
        },
      }),
    );
    renderDevtools("agents", undefined, undefined, REGISTRY);

    const unavailable = await screen.findByTestId("ph-agents-unavailable");
    expect(unavailable.getAttribute("data-code")).toBe("bad_token");
    expect(unavailable.textContent).toContain("The dev server restarted");
    expect(screen.getByTestId("ph-reload")).toBeTruthy();
    expect(screen.queryByTestId("ph-agents-http")).toBeNull();
    expect(screen.getByTestId("ph-command").textContent).toContain(
      "claude mcp add",
    );
  });
});
