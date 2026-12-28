// @ts-check
import connect from "../connect/host.js";

const projects = {
  $output: { host: "switchboard", path: ["drives", "projects", "url"] },
};

export default /** @satisfies {PHHost} */ ({
  name: "demo",
  runner: { module: "@powerhousedao/host-core/runners/compound" },
  children: {
    api: { host: "switchboard", runner: { defaultVerb: "dev" } },
    browser: {
      host: "connect",
      reactor: {
        protocol: connect.reactor.protocol,
        backends: { server: { kind: "remote", remote: { url: projects } } },
        drives: [{ slug: "projects", remote: { url: projects } }],
      },
    },
  },
});
