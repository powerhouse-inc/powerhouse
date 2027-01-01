import type {
  KyselyPlugin,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
} from "kysely";
import { yieldWhenDue } from "../../shared/utils.js";

/**
 * PGlite can finish an entire migration or replay on the microtask queue.
 * Let timers run between statements without releasing the transaction.
 */
export class StartupYield implements KyselyPlugin {
  private checkpoint: (() => Promise<void>) | undefined = yieldWhenDue();

  transformQuery({ node }: PluginTransformQueryArgs) {
    return node;
  }

  async transformResult({ result }: PluginTransformResultArgs) {
    if (this.checkpoint) await this.checkpoint();
    return result;
  }

  finish() {
    this.checkpoint = undefined;
  }
}
