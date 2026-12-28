// @ts-check
export default /** @satisfies {PHHost} */ ({
  name: "agent",
  runner: { module: "@powerhousedao/clint/cli-runner" },
  reactor: {
    backends: {
      switchboard: {
        kind: "remote",
        remote: { url: "http://localhost:7478/d/projects" },
      },
    },
  },
});
