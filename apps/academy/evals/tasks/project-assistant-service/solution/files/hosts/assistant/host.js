// @ts-check
export default /** @satisfies {PHHost} */ ({
  name: "project-assistant",
  runner: { module: "@powerhousedao/clint/mastra-runner", port: 4912 },
  reactor: {
    backends: {
      switchboard: {
        kind: "remote",
        remote: { url: { $env: "PROJECTS_DRIVE_URL" } },
      },
    },
  },
  config: { prompts: { skillsDir: "agents", outDir: "dist/skills" } },
});
