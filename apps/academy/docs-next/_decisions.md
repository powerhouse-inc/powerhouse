# Decisions

Topics these pages leave out on purpose, and fixes that were rejected. The gap search skips every topic listed here, and the writer doesn't add one without a new decision. ph-cli skips files whose names start with `_`, so this file doesn't ship.

Each entry names the topic, the commands, flags or environment variables it covers, the decision, and the reason. To reverse a decision, delete its entry in the same change that adds the page.

## Deferred

- **Renown and identity.** Covers `ph login`, `ph logout`, `ph access-token`, the `--renown-*` flags, `RENOWN_URL` and `RENOWN_SOURCE`. Deferred. A page about permissions leaves Renown out too.
- **`ph update`.** Deferred: `ph install <name>@<version>` updates one package, and the pages say so.
- **`ph use`.** Covers `ph use` and `ph use-local`. Deferred with `ph update`.

## Not adding

- **Hand-written per-flag tables.** ph-cli ships the generated `cli-commands.md` and `ph-cmd-commands.md` beside the pages, and they list every flag of every command. A page names a flag when a task needs it. A flag that no page names is not a gap by itself.
- **Hosted Vetra Cloud.** Nothing in the repository supports it. Docker and the Hosts pages cover self-hosting.
- **A glossary or a cookbook.** They would duplicate `01-get-started/01-concepts.md`, the task-titled pages and the generated index. Add a missing term to Concepts instead.
