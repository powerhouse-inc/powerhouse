// @vitest-environment node
import {
  ReactorBuilder,
  ReactorClientBuilder,
} from "@powerhousedao/reactor-browser";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import {
  generateId,
  withSignaturePolicy,
} from "@powerhousedao/shared/document-model";
import type { DocumentOf } from "document-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { documentModels } from "../document-models/document-models.js";
import { Agent } from "../document-models/agent-module/index.js";
import { upgradeManifests } from "../document-models/upgrade-manifests.js";

// setupTests mocks the package for the editors; this needs a real reactor.
vi.unmock("@powerhousedao/reactor-browser");

type ClientModule = Awaited<ReturnType<ReactorClientBuilder["buildModule"]>>;
type AgentDocument = DocumentOf<typeof Agent>;

// PGlite's cold boot and the migrations outlast vitest's default budget.
const REACTOR_BOOT_TIMEOUT_MS = 30_000;

/**
 * The package mixes a model declared with `defineDocumentModel` (the agent)
 * with its legacy document models. A host registers the package as it ships:
 * `documentModels` and `upgradeManifests` from the package entry.
 */
describe("a reactor with vetra's document models", () => {
  let module: ClientModule | undefined;

  afterEach(async () => {
    await module?.reactor.kill().completed;
    module = undefined;
  });

  it(
    "creates a powerhouse/agent document in a drive and applies its operations",
    async () => {
      module = await new ReactorClientBuilder()
        .withReactorBuilder(
          new ReactorBuilder()
            .withDocumentModelSources([
              driveDocumentModelModule,
              ...documentModels,
            ] as never)
            .withUpgradeManifests(upgradeManifests),
        )
        .withCreateSignaturePolicy("legacy")
        .buildModule();
      const { client } = module;

      // Studio's addAgentWritableDocument reads the module from the client,
      // its version and its utils, before it creates a document.
      const served = await client.getDocumentModelModule("powerhouse/agent");
      expect(served.documentModel.global.id).toBe("powerhouse/agent");
      expect(served.version).toBe(1);
      const blank = served.utils.createDocument();
      expect(blank.header.documentType).toBe("powerhouse/agent");
      expect(Agent.utils.isDocumentOfType(blank)).toBe(true);

      const drive = withSignaturePolicy(
        driveDocumentModelModule.utils.createDocument(),
        "legacy",
        { id: generateId() },
      );
      drive.header.slug = "specs";
      drive.header.name = "specs";
      const created = await client.create(drive);

      const document = await client.createEmpty<AgentDocument>(
        "powerhouse/agent",
        { parentIdentifier: created.header.id },
      );
      expect(document.header.documentType).toBe("powerhouse/agent");
      expect(document.state.global.status).toBe("DRAFT");

      const updated = await client.execute<AgentDocument>(
        document.header.id,
        "main",
        [
          Agent.actions.setAgentName({ name: "Researcher" }),
          Agent.actions.setAgentId({ agentId: "researcher" }),
          Agent.actions.setAgentRole({ role: "SUB" }),
          Agent.actions.addInstructionSection({
            id: "base",
            title: "Base",
            content: "Find sources.",
          }),
        ],
      );
      expect(updated.state.global).toMatchObject({
        name: "Researcher",
        agentId: "researcher",
        role: "SUB",
        instructions: [{ id: "base", title: "Base", content: "Find sources." }],
      });

      // A declared error (a sub-agent without a description) is refused, not
      // thrown, and leaves the state as it was. The reactor's document view
      // carries no operations, so the unit tests check the recorded message.
      const refused = await client.execute<AgentDocument>(
        document.header.id,
        "main",
        [Agent.actions.setAgentStatus({ status: "CONFIRMED" })],
      );
      expect(refused.state.global.status).toBe("DRAFT");

      const confirmed = await client.execute<AgentDocument>(
        document.header.id,
        "main",
        [
          Agent.actions.setAgentDescription({ description: "Finds sources." }),
          Agent.actions.setAgentStatus({ status: "CONFIRMED" }),
        ],
      );
      expect(confirmed.state.global.status).toBe("CONFIRMED");

      const read = await client.get<AgentDocument>(document.header.id);
      expect(read.state.global.agentId).toBe("researcher");
      expect(read.state.document.version).toBe(1);
    },
    REACTOR_BOOT_TIMEOUT_MS,
  );
});
