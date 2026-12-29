// @ts-check
import config from "../../powerhouse.config.json" with { type: "json" };

export default /** @satisfies {PHHost} */ ({
  name: "project-switchboard",
  runner: {
    module: "@powerhousedao/ph-cli/runners/switchboard",
    port: config.reactor?.port ?? 4001,
    plugins: ["@powerhousedao/switchboard/plugins/attachments"],
  },
  reactor: {
    protocol: config.connect?.reactor ?? {},
    drives: [{ slug: "expenses", name: "Expenses" }],
  },
});
