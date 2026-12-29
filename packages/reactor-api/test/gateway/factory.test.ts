import type { ILogger } from "document-model";
import { describe, expect, it } from "vitest";
import { StitchingGatewayAdapter } from "../../src/graphql/gateway/adapter-gateway-stitching.js";
import { createGatewayAdapter } from "../../src/graphql/gateway/factory.js";

function recordingLogger() {
  const warnings: string[] = [];
  const noop = () => {};
  const logger: ILogger = {
    level: "warn",
    verbose: noop,
    debug: noop,
    info: noop,
    warn: (message: string) => warnings.push(message),
    error: noop,
    errorHandler: noop,
    child: () => logger,
  };
  return { logger, warnings };
}

describe("createGatewayAdapter", () => {
  it("builds the stitching gateway", async () => {
    const { logger, warnings } = recordingLogger();
    const adapter = await createGatewayAdapter("stitching", logger);
    expect(adapter).toBeInstanceOf(StitchingGatewayAdapter);
    expect(warnings).toEqual([]);
  });

  it('builds the stitching gateway for the removed "apollo", with a warning', async () => {
    const { logger, warnings } = recordingLogger();
    const adapter = await createGatewayAdapter("apollo", logger);
    expect(adapter).toBeInstanceOf(StitchingGatewayAdapter);
    expect(warnings).toEqual([
      expect.stringContaining('gateway adapter "apollo" was removed'),
    ]);
  });

  it("refuses a name it does not know", async () => {
    const { logger } = recordingLogger();
    await expect(
      createGatewayAdapter("graphql-mesh" as "stitching", logger),
    ).rejects.toThrow('Unknown gateway adapter "graphql-mesh"');
  });
});
