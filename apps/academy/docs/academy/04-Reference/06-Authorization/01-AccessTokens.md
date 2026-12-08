# Access tokens

An access token lets a tool that signs nothing itself (`curl`, a shell script,
a service in another language, a no-code integration) write to a switchboard
as you. You delegate a session to the host: the host makes the session's key,
you approve it with your own identity, and the host signs that tool's
document changes with the session's key. Every operation it writes reads
"session `<label>` acting for `<you>`".

A tool built on Powerhouse's TypeScript libraries does not need a token: it
signs its own writes (see [Every caller signs its writes](/academy/Reference/Authorization/EveryCallerSigns)).

## What a token may do

| | |
| --- | --- |
| Scope | `documents:write`: create, change and delete documents as you, through GraphQL (`/graphql`, its WebSocket) and HTTP `/mcp`, and read attachments |
| Administration | none. A token administers nothing, not even an operator's: no package installs, no AI gateway, no inspection levers |
| Other routes | refused with 401 `host-session-not-accepted`: package HTTP routes, the AI gateway, the credential and OAuth routes |
| Lifetime | 30 days at most (`--days`, and a host's `auth.hostSessions.maxDays`); whoever signs the session's credential refuses a longer one, whatever the host asks. There is no refresh: a new session after it ends |
| Withdrawal | at once: the next request with the token gets 401 |

The token has the form `phs_<session id>_<secret>`. It is shown once; the host
keeps only a hash of the secret, in `<dataDir>/.ph/host-sessions/<id>.json`.
Treat it as a password.

A host issues tokens wherever its own credential check runs. Turn it off with
`HOST_SESSIONS=false` (`auth.hostSessions.enabled: false`). A host that serves
only its admins (`AUTH_ENABLED` without document permissions) issues none: a
session there could read and write nothing.

## Create a token

```bash
TOKEN=$(ph token create --label billing --days 7)
```

`ph token create` runs the host's OAuth device grant (RFC 8628) and prints
only the token on stdout, so a script can keep it. How you approve depends on
who you are on this computer:

- **A pseudonym** (no `ph login`): it shows what you allow and asks `Approve?
  [y/N]`, then signs the session's credential with your pseudonym. `--yes`
  approves without asking; without a terminal it refuses unless `--yes` is
  given.
- **A Renown login**: it prints the host's consent page and opens it (never
  with `BROWSER=none`). Click **Approve with Renown** there and sign with your
  wallet. The command waits for the approval and then prints the token. This
  works only with a Renown that signs the token's label (see
  [Approving with Renown](#approving-with-renown)); the command prints the
  label you should see at Renown. A host refuses a credential Renown signs
  under its own label, and the command says so. What works today is a
  pseudonym: log out of that login (`ph logout --renown-url <its Renown>`;
  the command names the login and its Renown) and run the command again.

| Option | Default | |
| --- | --- | --- |
| `--url <host>` | this project's switchboard on localhost | the host, as its consent page names it |
| `--label <name>` | `ph token` | the session's name; the host appends its own (`ph token · localhost:4001`), and every operation the session signs carries both. The whole label is at most 64 characters: a longer name is refused, saying how many fit |
| `--days <n>` | 30 | 1 to 30 |
| `--replace <session>` | | a session to withdraw once the new token is issued: its id (or a prefix) or label |
| `--yes` | | approve without asking |
| `--json` | | print the whole token response |
| `--data-dir <dir>` | `PH_USER_DATA_DIR`, else the project | where `--replace` finds the session |

`--replace` resolves the session to replace before the grant starts, and
prints the new token before it withdraws the old one: if the withdrawal then
fails, you keep the new token and the command says which session to withdraw.

### In Connect

Connect's **Settings, Access Tokens** does the same in the browser. The tab
shows where a switchboard Connect is configured for (its backends, its remote
default drives) issues tokens. It lists your tokens there (label, how it was
granted and by whom, created, ends, last used), each with **Withdraw**, which
asks first. **New token** takes a label and 1 to 30 days, starts the
switchboard's device grant (`client_id=connect`), and shows what you would
allow, as the consent page does. How you approve depends on who you are in
that tab:

- **Signed in by link** (`ph dev`, `ph vetra`): the server on your computer
  that serves the page signs the session's credential with your pseudonym
  (`POST __ph/approve`). It approves only for a switchboard this Connect is
  configured for, and reads the grant from that switchboard itself: if the
  switchboard now describes it otherwise than the page showed you (its key,
  label or days), nothing is signed. It also takes only grants whose client
  says it is Connect (`client_id=connect`), but any client may say that: what
  binds the token to the switchboard is its label (see
  [A token names its host](#a-token-names-its-host)). A locked pseudonym asks
  its password; each wrong one slows the next try, and after five the tab
  asks no more until you open Connect by a fresh sign-in link. Tries sent at
  once count while they run: no more than five ever reach the key.

  While that server runs, any code on Connect's origin can ask it for a
  token: the tab, but also an editor package or a dependency loaded into the
  page, with no step outside the page. So the server prints a line in its
  terminal as it signs a token's credential, before the switchboard has it,
  and then the outcome:

  ```
  Signing access token "billing · localhost:4001" for http://localhost:4001 (30 days)
  Approved access token "billing · localhost:4001" for http://localhost:4001
  ```

  That first line is the sign, even when the switchboard answers an error
  (`Not approved: ...`): it may have kept the credential. A line you did not
  cause means code in the page asked for a token as you: withdraw it in the
  tab (or with `ph token withdraw`), and remove the package that asked.
- **This browser's pseudonym** (a hosted Connect without a login): the page
  signs the credential itself. Signed out, the tab shows the consent first;
  the pseudonym is made (if this browser has none), enrolled and signed in
  when you approve.
- **A Renown login**: the switchboard's consent page opens in a new tab;
  approve there with Renown, and the tab shows the token once you have. This
  works only with a Renown that signs the token's label (see
  [Approving with Renown](#approving-with-renown)): the switchboard refuses a
  credential Renown signs under its own label, and the tab says why. What
  works today: sign out and make the token again with this browser's
  pseudonym, or open Connect by the sign-in link `ph dev` or `ph vetra`
  prints.

The token is shown once, with a `curl` example against the switchboard's
`/graphql`.

### A token names its host

A switchboard writes its own name into the label of every grant it makes:
`<label> · <host>`, for example `billing · sb.example.com` (the host and port
of its issuer). The part after the last `·` is always the switchboard's; a
label you ask for may not hold `·`. That label is what you sign, and every
operation the session writes carries it.

A pseudonym signer (the server on your computer, `POST __ph/approve`; this
browser's pseudonym; `ph token approve`) refuses a label that names another
host than the one it reads the grant from, and says which two. A switchboard
refuses a credential whose label does not end in its own name. So a
switchboard in your config that shows you another switchboard's grant as its
own gets nothing from a pseudonym: the credential you would sign names the
other switchboard, and the signer refuses it; renamed, the other switchboard
refuses it. This binding covers the pseudonym signers only.

What a name covers: a host's name in a label is `host[:port]`, without the
scheme or a path. One origin is one trust domain: `http://h` and `https://h`
share a name, and so do two switchboards under path prefixes of one origin.
Give each switchboard its own host name (Vetra Cloud gives each tenant one),
and keep plain-http entries for a public name out of a Connect config. A
host without `PUBLIC_URL` names itself by the request's `Host` header, from
loopback only: a process on the same computer can choose the port the label
names. Set `PUBLIC_URL` on a host that others reach.

Every signer also decides the lifetime and the label rules itself: 1 to 30
days; a label of at most 64 characters with the host's name included (what
Renown's console shows), with no control, format or line-break characters,
no spaces around it, no `·` and no character that looks like one, whatever
the switchboard asks.

### Approving with Renown

With a Renown login, Renown signs the credential, at its console, and the
switchboard builds the console link. The label binding above does not hold
for it: a switchboard can send you to Renown's console for another host's
grant. Renown's console page (renown.id with its console change) names the
host the session is for and the session's label. Check both before you
sign, against the switchboard you meant and the label you asked for.

A switchboard takes a Renown approval only when Renown signs the token's own
label, as it takes any other approval. A Renown that signs its own label
instead (`renown-app`: renown.id before its console change, which also signs
without a click) is refused, the grant with it, and the tab, `ph token
create` and the consent page say why. Until the Renown your switchboard uses
signs the label, approve with a pseudonym: `ph token approve`, this browser's
pseudonym in Connect, or Connect opened by a sign-in link.

## Use it

Send it as a bearer to `/graphql`:

```bash
curl -s http://localhost:4001/graphql \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query":"mutation($id:String!){renameDocument(documentIdOrSlug:$id,name:\"Q4 report\"){id name}}","variables":{"id":"<document-id>"}}'
```

With a token, the mutations a host refuses an unsigned caller work: the host
builds the actions and signs them with the session's key. The same holds for a
document model's own mutations and for HTTP `/mcp`'s write tools.

## The consent page

`<host>/oauth/device?user_code=WXYZ-BCDF` shows what you would allow: the host
and its key, the session's label and key, "may sign document changes as you;
no administration", the end date, the client that asked, where it asked from
and when. Approve only a code you started yourself in the last 10 minutes.
Opening the page approves nothing. A code lasts 10 minutes.

The page has three ways out:

- **Deny**: the device or tool gets no token.
- **Approve with Renown**: for a Renown login. The page sends you to Renown's
  console, which signs a credential for the session's key. It works only
  with a Renown that signs the session's label; check the host and label
  Renown's page names (see [Approving with Renown](#approving-with-renown)).
- `ph token approve WXYZ-BCDF --url <host>`, printed on the page: for a
  pseudonym on this computer.

## Approve a code a tool shows

```bash
ph token approve WXYZ-BCDF --url http://localhost:4001
```

`ph token approve` reads the grant from the host, refuses a code another host
issued or a label that names another host, shows the details, asks, and
signs the session's credential as your pseudonym. A Renown login approves on
the host's page instead, with a Renown that signs the session's label. Use it
for a device or tool that started a grant itself, such as an MCP client (see
[MCP clients](/academy/Reference/Authorization/MCPClients)).

## List and withdraw

```bash
ph token list
ph token withdraw billing
```

`ph token list` reads the host sessions of this store from its files: ID,
label, who, how it was granted, the client, created, ends, last use, and
state (`live`, `ended`, `withdrawn`). `ph token withdraw <id|label>` takes an
id prefix or a label, whole (`billing · localhost:4001`) or as you asked it
(`billing`); a running host refuses the session's tokens from their next
request. Both take `--data-dir`. With `--url <host>` they ask the host
instead, with a bearer of your own `ph-cli` session, and list or withdraw only
your sessions there.

That bearer is not a host session token. It names the host it is sent to
(`aud`, the authority of `--url`), so the host cannot replay it at another
one: a host refuses a bearer that names another host. A host on a network
binds bearers to itself once `PUBLIC_URL` is set; see
[Every caller signs](/academy/Reference/Authorization/EveryCallerSigns).

A token also withdraws itself: `POST <host>/oauth/revoke` with
`token=<token>` (RFC 7009).

## Tokens beside credentials

`ph credentials` lists and withdraws the credentials a host accepts by its own
record (`.ph/credentials` in the data folder): those of your own sessions
(`ph-cli`, `ph mcp`'s, Studio's agent, Connect's sign-in), and those of host
sessions (source `host-session`).

```bash
ph credentials list
ph credentials withdraw <id|address|label>
```

Withdrawing a host session's credential withdraws the session: its token is
refused from the next request, the same as `ph token withdraw`.

## After a restore

A backup of the data folder holds the host sessions with their keys and
hashes. Restored, sessions you withdrew after the backup come back until they
end. Run `ph token list` after a restore and withdraw what should be gone.
Keep the backup secret: it holds private keys.

## Related

- [OAuth endpoints](/academy/Reference/Authorization/OAuthEndpoints): the device grant, token and revoke routes
- [MCP clients](/academy/Reference/Authorization/MCPClients)
- [`ph token create`](/academy/Reference/CLITooling/PowerhouseCLI#token-create) in the CLI reference
