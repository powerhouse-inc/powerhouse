---
title: Check a host
description: Find every problem in a host file without starting it with `ph host check`, print a host and its members as JSON with `ph host export`, and type-check the host files with `tsc -p hosts`. Read it after you edit a file under `hosts/`, or when `ph run` refuses a host.
---

# Check a host

`ph host check <host>` runs the checks `ph run <host>` runs, without starting anything. It reports every problem it finds, grouped by host file, and exits with code 1 if there is one.

## Check a host file

Run:

```bash
ph host check switchboard
```

A host without problems prints one line:

```text
hosts/switchboard/host.js: ok
```

A problem prints under the file it comes from, with the stage that found it and the path of the field:

```text
hosts/switchboard/host.js
  declared  reactor.backends.main.remote.url: a "remote" backend needs remote.url, a switchboard drive address: ...
```

The stages, in the order `ph run` reaches them:

| Stage | Checks |
| --- | --- |
| `load` | The file loads: only the allowed imports, no `process.`, a value that survives a JSON round trip. |
| `declared` | The file against the runner's schema, before tokens resolve. |
| `resolve` | The `$env` and `$output` tokens resolve. |
| `resolved` | The file against the runner's schema, after tokens resolve. |
| `boot` | What the application would refuse when it starts, such as a Postgres store with no URL, or an environment variable that contradicts `reactor.protocol`. |

A compound host reports the problems of its members' files too. Warnings print under `warning` and don't change the exit code.

An `$output` token whose producer isn't running is checked against the producer's declared outputs only. The output then ends with `<n> output token(s) checked declared-only`.

## Check against another environment or verb

By default, the check uses the shell's environment and the project's `.env.local` and `.env`. `ph run` differs: its tokens see the shell's environment only, and it doesn't read `.env.local`. A check can therefore pass on a variable that `ph run` doesn't see. To check against one environment file only, such as the one a deployment uses:

```bash
ph host check switchboard --env deploy/production.env
```

The check runs at the `run` verb. To check another verb, which can turn plugins with `verbs` on or off:

```bash
ph host check vetra --verb dev
```

## Export a host as JSON

`ph host export <host>` prints the host as declared, with every member a compound names, as JSON. Tokens stay unresolved:

```bash
ph host export desktop --out desktop-host.json
```

Without `--out`, the JSON goes to standard output. The export has `format: "ph-host-export"`, `version: 1`, the project's `name` and `root`, the host under `host`, and its members under `members`, keyed by folder.

## Type-check the host files

Each scaffolded host file starts with `// @ts-check` and annotates its export with `/** @satisfies {PHHost} */`. To type-check every host file against its runner's types, run:

```bash
tsc -p hosts
```

`hosts/types.d.ts` holds the types. `ph generate hosts` rewrites it, with the `outputs.js` files.

## See what a host would do

- `ph run <host> --explain drives` prints the drives the host would serve, and which declaration or plugin adds each one.
- `ph run <host> --explain outputs` prints the outputs each host produces, the tokens that read them, and the start order.
