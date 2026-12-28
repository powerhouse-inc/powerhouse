// @ts-check
export default /** @satisfies {PHHost} */ ({
  name: "project-assistant",
  runner: { module: "@powerhousedao/clint/mastra-runner", port: 4910 },
  reactor: {
    backends: {
      switchboard: {
        kind: "remote",
        remote: { url: "http://localhost:7478/d/powerhouse" },
      },
    },
  },
});
