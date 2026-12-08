---
title: Store attachments
description: Serve attachments from Switchboard with the `attachments` plugin, keep the bytes on the filesystem or in an S3-compatible bucket with `PH_ATTACHMENT_STORAGE`, sign download URLs with `PH_ATTACHMENT_URL_SIGNING_SECRET`, and decide reads by document policy. Read it before you deploy a Switchboard whose documents hold files.
---

# Store attachments

Switchboard stores the bytes of attachments, on its filesystem by default or in an S3-compatible bucket. You configure it with environment variables of the Switchboard process. In `ph vetra`, the defaults work and the bytes land in `.ph/attachments/`.

## Serve the attachment routes

The `@powerhousedao/switchboard/plugins/attachments` plugin serves the `/attachments` HTTP routes that Connect uses to upload and download. `ph init` lists it in `runner.plugins` of `hosts/switchboard/host.js`, and the `vetra` host includes the plugins of that host:

```js
// hosts/switchboard/host.js, inside runner
plugins: [
  "@powerhousedao/switchboard/plugins/mcp",
  "@powerhousedao/switchboard/plugins/attachments",
  "@powerhousedao/switchboard/plugins/workflows",
],
```

- The plugin takes no settings. A `config` with any key fails when the host starts.
- Without the plugin, Connect can't upload or download attachments from that Switchboard. Subgraphs and processors still read them through their own clients.

## Keep the bytes on the filesystem

Filesystem storage is the default, with `PH_ATTACHMENT_STORAGE` unset or set to `filesystem`. Switchboard writes the bytes to an `attachments` folder beside its read-model store, `.ph/attachments/` by default. It keeps their metadata in the read-model database.

:::warning
The `attachments` folder sits beside the read-model store only when that store is a PGlite folder. When Switchboard keeps its read model in a Postgres database, filesystem storage writes to `reactor-attachments` in the operating system's temporary folder. Use S3 storage for such a deployment. [Choose Switchboard's storage](../11-hosts/04-choose-switchboard-storage.md) covers how the read-model store is chosen.
:::

A download from filesystem storage goes through a URL that Switchboard signs. Set the secret:

| Variable | Value |
| --- | --- |
| `PH_ATTACHMENT_URL_SIGNING_SECRET` | At least 32 characters, with no space at the start or the end. Give every Switchboard that shares the storage the same value. A shorter value stops Switchboard at start. |

Without the secret, on filesystem storage:

- With `NODE_ENV=production`, every download that Connect starts fails with status 503, `Attachment download signing is not configured`.
- In any other environment, Switchboard signs with a random secret of its own. Its URLs stop working when it restarts, and other instances refuse them. It logs a warning at start.

## Keep the bytes in S3

Set `PH_ATTACHMENT_STORAGE=s3` and the bucket's variables:

| Variable | Required | Value |
| --- | --- | --- |
| `PH_ATTACHMENT_S3_ENDPOINT` | Yes | The provider's `https://` URL. `http://` is accepted for `localhost`, `127.0.0.1` and `[::1]` only. |
| `PH_ATTACHMENT_S3_REGION` | Yes | The bucket's region. |
| `PH_ATTACHMENT_S3_BUCKET` | Yes | The bucket's name. Keep the bucket private. |
| `PH_ATTACHMENT_S3_ACCESS_KEY_ID` | Yes | The access key. Only Switchboard reads it. |
| `PH_ATTACHMENT_S3_SECRET_ACCESS_KEY` | Yes | The secret key. Only Switchboard reads it. |
| `S3_ATTACHMENT_PREFIX` | No | The prefix of the object keys. Default `attachments`. |
| `PH_ATTACHMENT_S3_FORCE_PATH_STYLE` | No | `true` for path-style URLs, as some S3-compatible providers need. Default `false`. |
| `PH_ATTACHMENT_S3_UPLOAD_TTL_SECONDS` | No | The lifetime of an upload URL. Default `900`. |

- A missing or invalid value stops Switchboard at start. S3 storage never falls back to the filesystem.
- A download URL takes its lifetime from `ATTACHMENT_DOWNLOAD_TARGET_MAX_TTL_SECONDS`, below. Switchboard checks `PH_ATTACHMENT_S3_DOWNLOAD_TTL_SECONDS` at start, but its download URLs don't use it.
- S3 storage needs no signing secret. Switchboard presigns the bucket's URLs with the access keys.
- An object's key is `<prefix>/<first 2 hex digits>/<next 2 hex digits>/<hash>`.
- Switchboard checks each request and answers with a presigned URL. The browser then sends the bytes to the bucket and reads them from it, so the bucket's CORS rules must accept `PUT` and `GET` from Connect's origin.
- `getShareLink` of the attachment client works with S3 storage only.

## Limit the lifetime of download URLs

`ATTACHMENT_DOWNLOAD_TARGET_MAX_TTL_SECONDS` is the lifetime of a download URL, with either kind of storage. A request that asks for a shorter lifetime gets it, and a longer one gets this value. The default is `300`. A value greater than `604800`, 7 days, counts as `604800`. Switchboard ignores a value that isn't a positive integer, logs a warning, and keeps the default. Anyone who holds a URL can read the file until it expires.

## Decide reads by the document's policy

By default, Switchboard decides an attachment read with the host's permissions on the referencing document. `ATTACHMENT_READS_FOLLOW_DOCUMENT_POLICY=true` decides it with the document's own policy instead. Only the value `true` turns it on.

It needs `REACTOR_AUTH_ENFORCEMENT=true`. Without that, Switchboard refuses to start. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md) for how Switchboard checks callers.

## Where to set the variables

Set them in the environment of the Switchboard process. [Configure Switchboard](../11-hosts/03-configure-switchboard.md) covers the switchboard host, and [Switchboard environment variables](../11-hosts/13-switchboard-environment-variables.md) lists the other variables.
