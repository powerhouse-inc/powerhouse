---
title: The `assistant` and `cli` hosts
description: "Two scaffolded hosts: `assistant`, an OpenAI-compatible agent API attached to the project's running Switchboard, with its model, API key, port and prompt sources in `agents/`; and `cli`, which runs Switchboard and Connect together with Connect as a client. Plus `agent`, the host `ph generate agent` writes, which runs the project's own Cli in the terminal. Read it to run any of them or to configure the agent."
---

# The `assistant` and `cli` hosts

`ph init` writes two hosts beside `connect`, `switchboard`, `vetra` and `desktop`. The `assistant` host serves an agent over the project's documents. The `cli` host runs Switchboard and Connect as one stack.

## The `assistant` host

`hosts/assistant/host.js` runs `@powerhousedao/clint/mastra-runner`. It serves an OpenAI-compatible chat API, and its agent works on the documents of a Switchboard that already runs. It never starts one.

To run it:

1. Start Switchboard: `ph run switchboard`, `ph vetra`, or a compound host that has a switchboard member.
2. Run `ph run assistant`.

If the Switchboard isn't reachable, the start fails.

The API listens on `assistant.port` from `powerhouse.config.json`, and 4910 without it:

| Endpoint | Answers |
| --- | --- |
| `POST /v1/chat/completions` | A chat completion, streamed as server-sent events or returned whole. Each request carries the whole conversation. |
| `GET /v1/models` | The model list. |
| `GET /ready` | Readiness. |

### Choose the model

Without a model, the host answers as a demo agent. To use a model, uncomment the two lines in `config`:

```js
// hosts/assistant/host.js
config: {
  model: "openrouter/anthropic/claude-sonnet-4.5",
  apiKey: { $env: "OPENROUTER_API_KEY" },
  prompts: { skillsDir: "agents", outDir: "dist/skills" },
},
```

| Key | Meaning |
| --- | --- |
| `model` | A Mastra model router id, such as `openrouter/<vendor>/<model>`. |
| `apiKey` | The provider's API key. Write it as an `$env` token so it stays in the environment. `ph run assistant` fails and names the variable when it's unset. |
| `instructions` | Instructions for the agent. |
| `prompts` | Where `build` reads the prompt sources (`skillsDir`, `agentsDir`) and writes the result (`outDir`). |

### Write the agent's prompts

`agents/` holds the prompt sources:

| Path | Holds |
| --- | --- |
| `agents/profiles.json` | The profiles to build: `[{ "name": ..., "sections": [...] }]`. |
| `agents/agent-profiles/` | Profile sections, joined in the order a profile lists them. The scaffold writes `AgentBase.md`. |
| `agents/skills-tpl/<skill>/` | Handlebars skill templates, compiled to a `SKILL.md` and its references. |
| `agents/skills-ext/<skill>/` | Skills copied as they are. |

To compile them into `dist/skills/`, run:

```bash
ph run assistant build
```

It prints the number of skills and profiles it compiled.

### Point it at another Switchboard

`reactor.backends.switchboard.remote.url` names the Switchboard by the address of one of its drives. The scaffold reads it from the running `switchboard` host's outputs. To attach to a Switchboard elsewhere, write a drive address there:

```js
remote: { url: "https://switchboard.example.com/d/powerhouse" },
```

## The `cli` host

`hosts/cli/host.js` is a compound host: `ph run cli` starts the `switchboard` host, then the `connect` host, as one stack.

- The drive lives in Switchboard.
- Connect keeps no reactor of its own. It is a client of Switchboard over GraphQL and stores nothing in the browser.
- Connect attaches every drive Switchboard serves, the declared ones and the ones plugins add, such as the Workflows drive.

The standalone `connect` host stays as it is: it runs its own reactor in the browser. In the `desktop` host, Connect keeps a synced copy of each Switchboard drive in the browser instead.

At `run`, both members start at `run`: Switchboard serves the project's build in `dist/`, so run `ph build` first, and Connect starts its studio server. To build both, run `ph run cli build`. To see the start order, run `ph run cli --explain outputs`.

See [Compound hosts](09-compound-hosts.md) for how a compound host names and changes its members.

## The agent host

`ph generate agent --name <name>` writes a third kind of host, `hosts/agent/host.js`, together with the project's Cli. The host runs `@powerhousedao/clint/cli-runner`: `ph run agent` runs the package's `./cli` export in the terminal, attached to the running Switchboard like the assistant host, and `ph run agent build` compiles `agents/` into `dist/skills/`.

The command writes, for `--name main`:

| Path | Written | Holds |
| --- | --- | --- |
| `agents/main.agent.ts` | Always; an agent that exists is refused | The agent's factory: `createMainAgent(ctx, m, { memory, workspace })` builds the Mastra `Agent` with its id, model, tools and `agents` record. The spec-driven generator rewrites it from the Agent document. |
| `agents/agent-profiles/main.md` | Once | The agent's instructions, compiled by `ph run agent build`. |
| `agents/profiles.json` | Merged by name | The one profile list: `{ "name": "main", "sections": ["main.md"], "skills": [] }`. |
| `agents/agent.ts` | Once | The assembly the Cli loads: helpers, memory and the main agent, wrapped as the Cli's agent. Hand code goes here. |
| `cli/index.ts` | Once | `defineCli` with `prompts.agents` read from `profiles.json`, and `configureAgent` loading `agents/agent.ts`. |
| `hosts/agent/host.js` | Once | The host this section describes. |
| `powerhouse.manifest.json` | Always | The `agents` list, `[{ id, name }]`. |
| `package.json` | When new | `@powerhousedao/clint` and the Mastra peers, installed unless `--skip-install`. |

The agent id is the kebab-case name and must match `^[a-z][a-z0-9-]*$`. `--role sub` writes a sub-agent without memory or workspace of its own; `--parent main` adds it to `agents/main.agent.ts` under its `agents` record, by key, or tells you what to paste when the record isn't there. `--all` re-syncs `profiles.json` and the manifest from the `agents/*.agent.ts` files and rewrites no agent file.

The factory reads the model from `PH_AGENT_MODEL` (`openrouter/anthropic/claude-sonnet-4.6` by default, an OpenRouter router id like the assistant host's) and the key from `OPENROUTER_API_KEY`. Then:

```bash
pnpm build
ph run agent build
ph run agent
```

`pnpm build` bundles `agents/profiles.json` into the Cli, while `ph run agent build` reads it from the source tree: after you add a profile or an agent, run `pnpm build` again before `ph run agent`, or the Cli doesn't know the new id.
