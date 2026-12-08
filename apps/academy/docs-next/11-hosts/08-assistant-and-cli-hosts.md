---
title: The `assistant` and `cli` hosts
description: "Two scaffolded hosts: `assistant`, an OpenAI-compatible agent API attached to the project's running Switchboard, with its model, API key, port and prompt sources in `agents/`; and `cli`, which runs Switchboard and Connect together with Connect as a client. Read it to run either one or to configure the agent."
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
