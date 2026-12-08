---
title: Choose Switchboard's storage
description: Keep Switchboard's two stores, the reactor store and the read model store, in PGlite folders or in Postgres, set them in the host file or with `PH_REACTOR_DATABASE_URL`, `DATABASE_URL` and `PH_SWITCHBOARD_DATABASE_URL`, and run migrations or reset local storage. Read it before you deploy Switchboard or move its data.
---

# Choose Switchboard's storage

Switchboard keeps two stores:

- The reactor store holds documents and their operations.
- The read model store holds what the read models and processors build from them.

Each store is a PGlite folder or a Postgres database. Without configuration, both are PGlite folders: `.ph/reactor-storage` and `.ph/read-storage`. `PH_USER_DATA_DIR` moves the whole `.ph` tree under another root.

## Use Postgres in the host file

Set the storage of the host's backend in `hosts/switchboard/host.js`:

```js
// hosts/switchboard/host.js
reactor: {
  backends: {
    main: {
      kind: "in-process",
      storage: { kind: "postgres" },
    },
  },
  protocol: config.connect?.reactor ?? {},
  drives: [{ slug: "powerhouse", name: "my-project" }],
},
```

`storage: { kind: "postgres" }` without a `url` takes the URL from `PH_REACTOR_DATABASE_URL`, else `PH_SWITCHBOARD_DATABASE_URL`, set in the shell or in `.env`. The password stays out of the file. Without either variable, `ph run switchboard` refuses to start: `the reactor's storage is Postgres, but nothing names the database`.

The backend's fields:

| Field | Meaning |
| --- | --- |
| `storage: { kind: "postgres", url }` | The reactor store in Postgres. |
| `storage: { kind: "path", dataDir }` | The reactor store in a PGlite folder. `dataDir` takes `"${userData}/..."` or `{ $env: "NAME" }`. |
| `readModel: { url }` | The read model store: a Postgres URL or a PGlite folder. Without it, `.ph/read-storage`. |

`readModel.url` must not name the reactor's `dataDir`. Two PGlite instances on one folder corrupt it, so the host file refuses that.

A backend with a `readModel.url` and no `storage` still keeps the reactor store at that URL, with a warning. Set `storage` to the same URL instead: the fallback stops working in 6.4.

## Use Postgres from the environment

Without a `storage` block in the host file, the environment names the stores:

| Variable | Store |
| --- | --- |
| `PH_REACTOR_DATABASE_URL` | The reactor store. |
| `DATABASE_URL` | The read model store. |
| `PH_SWITCHBOARD_DATABASE_URL` | Both stores, where the two preceding variables are unset. |

Each takes a `postgres://` or `postgresql://` URL, or a PGlite folder. One Postgres database can hold both stores.

:::warning
`DATABASE_URL` moves only the read model store. With `DATABASE_URL` alone, documents stay in the PGlite folder `.ph/reactor-storage`. Set `PH_REACTOR_DATABASE_URL` too, or use `PH_SWITCHBOARD_DATABASE_URL`.
:::

A value the host file sets wins over the environment, except a `PH_REACTOR_DATABASE_URL` that the shell sets, which wins over the host's reactor store.

## Run migrations

Switchboard runs the reactor store's migrations when it starts. To run them on a Postgres reactor store before a start, such as in a deploy step, run:

```bash
ph run switchboard migrate
```

To list them, executed or pending, without running them:

```bash
ph run switchboard migrate-status
```

Both use the reactor store `ph run switchboard` would open. `--db-path <url>` after the verb names another one. Without a Postgres URL, both print this and exit, because Switchboard migrates PGlite when it starts:

```text
No PostgreSQL URL configured. Skipping migrations.
(PGlite migrations are handled automatically on startup)
```

## Reset local storage

To delete the PGlite stores and start from empty, run:

```bash
ph run switchboard reset
```

It asks for confirmation. `--yes` skips the question, and is required without a terminal. Reset refuses a Postgres store.

`ph vetra` uses the same `.ph` folders. Stop Vetra before a reset.

## Settings that moved

In a project with host files, `ph run` warns about each of these keys of `powerhouse.config.json`, and 6.4 refuses them. `ph run switchboard` doesn't read `reactor.storage` or `switchboard.database.url`.

| Key | Move it to |
| --- | --- |
| `reactor.storage` | `reactor.backends.<name>.storage` in `hosts/switchboard/host.js` |
| `switchboard.database.url` | `reactor.backends.<name>.storage.url` in `hosts/switchboard/host.js` |
| `reactor.https` | `config.switchboard.server.https` in `hosts/switchboard/host.js` |

The classic commands `ph switchboard --db-path <path>`, `--migrate`, `--migrate-status` and `--reset` still work, and stop working in 6.4. `--db-path` there names one location for both stores.
