# Upgrading identities to 6.4

Powerhouse 6.4 changes who signs a write (every caller signs its own, see
[Every caller signs its writes](/academy/Reference/Authorization/EveryCallerSigns))
and who administers a host (its operators). This page lists what a project
upgrading from 6.3 or earlier has to act on, and what `ph migrate` does for
it.

## The identity step of `ph migrate`

`ph migrate` checks the version you asked for, then runs the identity step,
then moves the project to that version: a mistyped version stops the command
before anything is withdrawn. `ph migrate --identity` runs the step alone.

```bash
ph migrate --identity --dry-run   # what it would do: asks Renown nothing, writes nothing
ph migrate --identity
```

The step acts on a Powerhouse project (a `powerhouse.config.json` beside a
`package.json`, in the current folder or above). Outside one,
`ph migrate --identity` stops with `not in a Powerhouse project`, and plain
`ph migrate` skips the step; with `PH_USER_DATA_DIR` set, the step acts on that
data folder's `.ph` alone. It never deletes a folder that holds your identity
home (`PH_IDENTITY_HOME`).

Each item acts on what it finds, so a second run says `nothing to do`:

1. **The project's Renown login** (`.ph/.renown.json` with a user). Before
   6.4, `ph login` wrote it into the project, and the switchboard signed every
   caller's write as that login. The step withdraws its credential at Renown
   with a bearer of `.ph/.keypair.json`, keeps the credential as a tombstone
   in `.ph/credentials/withdrawn/`, and deletes the file. `.ph/.keypair.json`
   stays: it is the switchboard's own key, and the history it signed stays
   valid as signed by that instance. Run `ph login` in the project afterwards:
   it logs in at the project's Renown (`auth.renown.url`, else
   `PH_CONNECT_RENOWN_URL`, else the default), into your home folder; one
   login per Renown (see [Logins in the project](#logins-in-the-project)).
2. **Studio's agent login** (`.ph/vetra/agent/`): withdrawn and kept the same
   way, then the folder is deleted. Studio's agent signs as its own labelled
   session now. Both `preview-trusted-keys.json` files (`.ph/` and
   `.ph/vetra/`) are deleted.
3. **The owner claim** (`.ph/.owner.json`): deleted, and the address it named
   printed with the `ADMINS` line to set for a deployment.
4. **Dead settings.** `auth.renown.source`, `auth.ownerClaim`,
   `auth.offlineCredentials` and `auth.resolveIdentity` are removed from
   `powerhouse.config.json`, which keeps its own indentation and line ends;
   `RENOWN_SOURCE` and `RESOLVE_CALLER_IDENTITY`
   from `.env`. In `hosts/`, each line that still sets one (and
   `identity.storagePath`) is reported with its file and line, for you to
   edit.
5. **`.ph` out of git.** `.ph/.gitignore` (`*`) is written when missing, and
   the `.ph` files git tracks are listed: untrack them with
   `git rm -r --cached .ph`, and replace a key that was ever committed.
6. **Administration.** It reports who administers the host over HTTP
   (`ADMINS` in the environment, in `.env`, or `auth.admins`), or `No
   administrator configured for deployments`.
7. **A 6.3 host's record of unsigned writes** (`.ph/unsigned-writes/`): it
   prints once how many writes the host signed for its callers, by code and
   field, then deletes the folder. Each of those callers needs a signed client
   now.

### How a login is withdrawn

The step asks `https://www.renown.id` first, where `ph login` logged in before
6.4, or the Renown you name with `--renown-url <url>` (an `http:` or `https:`
URL). No environment variable changes which Renown is asked first. The step
prints which Renown it asks and why.

A login file from before 6.4 does not say which Renown it was made at (one
6.4 wrote records it, and the step asks that Renown alone). So when the first
Renown answers that it never held such a login, that is no proof the login is
gone, and the step asks the read models of the other Renowns the login may
have been made at, each once:

- the project's own Renown: `auth.renown.url` in `powerhouse.config.json`
  (which selects the login since 6.4), and Connect's `connect.renown.url`;
- `https://www.renown.id`, where `ph login` logged in before 6.4;
- `https://renown-staging.vetra.io`, 6.4's default Renown;
- `PH_CONNECT_RENOWN_URL`, from the environment of `ph migrate` and from the
  project's `.env` (read, not loaded). 6.3's `ph login` logged in at the
  Renown this variable named, so a login made with it set lives there.

For each login the step goes on until one of these settles it:

1. **Expired.** Nothing to withdraw: the step keeps its credential as a
   tombstone and deletes the files, asking Renown nothing.
2. **Withdrawn with its own key.** A bearer of the login's session key
   (`.ph/.keypair.json`, or the agent's) asks Renown to withdraw the
   credential. Renown withdraws it: done.
3. **Refused, the key file gone, or another answer.** When Renown refuses the
   key, the key file is gone, or Renown answers with an error (or offers no
   withdraw), the step asks Renown's read model, which needs no proof,
   whether it still holds the credential. Withdrawn already (with your
   wallet, say) or expired there: done.
4. **The key is in `PH_RENOWN_PRIVATE_KEY`.** A login before 6.4 signed with
   that variable's key when it was set. When the key file is gone, or Renown
   refused a key file that is not the key the credential names, and the
   variable holds the key the credential names, the step withdraws with it.
   ph-cli loads no `.env`: set the variable in the environment of
   `ph migrate` itself.
5. **Never held there.** Renown answers that it holds no such credential, or
   its read model never held it: the step asks the other Renowns above. One
   that holds the login withdraws it, with the same keys as in steps 2 to 4,
   and the step says which Renown and why. One that does not answer keeps the
   files: the step names it and the command to run once it answers,
   `ph migrate --identity --renown-url <it>`. Only when every one of them
   answers that it holds the login no more, or never held it, is the item
   done. A "revoked" or "expired" answer counts from the Renowns you
   configured yourself only (`--renown-url`, `www.renown.id`, the default,
   `PH_CONNECT_RENOWN_URL` in the environment): a Renown the project's files
   name (`auth.renown.url`, `connect.renown.url`, `PH_CONNECT_RENOWN_URL` in
   `.env`) withdraws a login it holds, but its word alone keeps the files,
   and the step names `ph migrate --identity --renown-url <it>` to take it.
6. **Otherwise** the item's files stay, the step prints why and Renown's page
   (`<renown>/me`) where you withdraw it with your wallet, and the command
   exits 1. Withdraw it there, then run `ph migrate --identity` again: step 3
   finds it withdrawn and finishes the item. Or delete the file once you
   have withdrawn it.

When Renown cannot be reached at all, the item's files stay and a later run
tries again. A login that names no credential cannot be withdrawn by its id:
the step keeps its files, unless the read models say it is held nowhere, and
points you to your wallet's page; withdraw it there, then run the step again
(or delete the file once you have withdrawn it). The other items go on in
every case.

A 6.4 switchboard that finds these files logs a warning naming them and
`ph migrate`. It never withdraws or deletes anything itself.

## What 6.4 removed

### Unsigned write helpers of `@powerhousedao/reactor-browser`

`reactorGraphqlCreateDocument`, `reactorGraphqlDeleteDocument`,
`reactorGraphqlDeleteDocuments` and `reactorGraphqlMutateDocument` sent
unsigned writes through the store's GraphQL client, which a 6.4 host refuses
every time. They are gone. The read helpers (`reactorGraphqlFetch*`) and
`useInitReactorGraphqlClient` stay.

| Removed | In an app (the store's reactor client) | Elsewhere (`GraphQLReactorClient` with a `signer`) |
| --- | --- | --- |
| `reactorGraphqlCreateDocument` | `addDocument` | `write.create`, or `write.drives.addFile` to file it in a drive |
| `reactorGraphqlMutateDocument` | `dispatchActions` | `write.execute` |
| `reactorGraphqlDeleteDocument`, `reactorGraphqlDeleteDocuments` | `deleteNode` | `write.deleteDocument` |

In an app, `useReactorClient()` returns the store's client, which signs as the
person signed in. Elsewhere, build a `GraphQLReactorClient` from
`@powerhousedao/reactor-browser/graphql-client` with a `signer`, as
[Every caller signs its writes](/academy/Reference/Authorization/EveryCallerSigns#sign-in-your-own-client)
shows.

### The owner claim

`auth.ownerClaim` made the first person to sign in a host's administrator and
recorded them in `.ph/.owner.json`. Nobody claims a host in 6.4. Its
operators administer it: the `ADMINS` of a deployment, and whoever runs it on
this computer (`PH_OPERATOR=os-user`, which `ph run`, `ph dev` and
`ph switchboard` pass). `auth.ownerClaim` is accepted, ignored and warned of;
`ph migrate` removes it and the file.

### Settings that do nothing

| Setting | Since 6.4 |
| --- | --- |
| `RENOWN_SOURCE`, `auth.renown.source` | a host checks a credential's record in its data folder, then Renown; a record answers until it ends or is withdrawn, and the host re-checks its records at their Renown in the background about every minute (`PH_CREDENTIAL_REFRESH_INTERVAL`), so a withdrawal at Renown reaches it at the next check |
| `auth.offlineCredentials` | Renown's answers are always kept; `REFUSE_UNSEEN_CREDENTIALS_OFFLINE` refuses an unseen credential while Renown cannot be reached |
| `RESOLVE_CALLER_IDENTITY`, `auth.resolveIdentity` | a bearer is always verified when one is sent |
| `identity.storagePath` | the switchboard signs as its instance key only, never as a login |

Each is accepted and warned of at boot. `ph migrate` removes them from
`powerhouse.config.json` and `.env`, and reports them in host files.

### Logins in the project

`ph login` writes to your home folder (`~/.ph/identities/renown/`), never into a
project: one login per Renown, the default Renown's in that folder and any other
in a folder named for it. A project names its Renown in `auth.renown.url`
(`ph init --renown <url>` writes it), and `ph` uses your login there;
`PH_CONNECT_RENOWN_URL` counts only where no project names one. `ph logout`
withdraws one login at its Renown and deletes it (`--all` for every one). A
login file from 6.4.0-next.6 or earlier, or 6.3, records no Renown and is
listed as the default Renown's: `ph logout` reaches it by that URL, or through
`PH_CONNECT_RENOWN_URL` (where 6.3's `ph login` logged in); a project's
`auth.renown.url` or `--renown-url` naming another Renown says "Not logged in"
there and touches nothing. Such a login is deleted on evidence only: the
Renown asked withdrew it, or the switchboard read model of a Renown you
configured yourself (the one asked, `www.renown.id`, the default,
`PH_CONNECT_RENOWN_URL` in the environment) says it is revoked or expired; a
read model that holds it has that Renown withdraw it. A Renown the project's
files name (`auth.renown.url`, `connect.renown.url`, `PH_CONNECT_RENOWN_URL` in
`.env`) is asked too and withdraws a login it holds, but its revoked or expired
answer alone settles nothing: the login stays, and `ph logout` says why. A
refusal (a 6.4 Renown refuses a bearer it
issued no credential to), no answer, "not found", or a Renown without a
switchboard that does not serve it is no evidence: the login and its key stay,
`ph logout` names the wallet page (`/me`) and exits 1; `--force` deletes them
anyway. Nobody logged in, you act as your pseudonym, `Anonymous 0x...`:
`ph whoami` shows which.

## After the upgrade

- Scripts that wrote unsigned: `ph mutate`, or an access token
  (`ph token create`).
- Services: an identity of their own (`ph identity new`, `PH_IDENTITY_KEY`).
- MCP clients: `ph mcp`, or sign in to `/mcp`
  ([MCP clients](/academy/Reference/Authorization/MCPClients)).
- Deployments that administer over HTTP: `ADMINS`.
- Hosts reached over a network or through a proxy: `PUBLIC_URL`, the URL
  clients use. A bearer names the host it is sent to, and a host takes it
  only when it names that host
  ([a bearer names its host](/academy/Reference/Authorization/EveryCallerSigns)).
  Scripts that send `ph access-token` tokens pass `--audience <url>`.
  Custom token providers pass their target's `aud` on
  ([Auth](/academy/Reference/ReactorBrowserClient/ApiReference#auth)).
- Clients that enrol a credential over HTTP (a browser pseudonym, vetra-cli's
  agent): the same release as the host, both ways. An enrolment names the
  host's URL: a host of this release refuses one from a client on
  6.4.0-next.7 or older (it says the client must update), and a host on
  6.4.0-next.7 or older refuses one from a client of this release, as a
  signature that does not match (the client says the host may be older and
  must be updated).
