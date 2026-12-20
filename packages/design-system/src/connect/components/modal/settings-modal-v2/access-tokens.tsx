import { Icon } from "#design-system";
import { Input } from "#design-system/ui";
import { useEffect, useId, useState, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import { ConnectConfirmationModal } from "../confirmation-modal.js";

/**
 * Connect's "Access Tokens" settings tab (F3e part 2): the host session
 * tokens a person made at a switchboard, for a tool that signs nothing
 * itself. Its states come from the page; this only shows them.
 */

/** One of the person's host sessions at the switchboard. */
export type AccessTokenRow = {
  id: string;
  label: string;
  /** How it was issued: `device` (a device code) or `code` (an app's sign-in). */
  grant: string;
  /** Who asked for it. */
  clientId: string;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
};

/** What the person allows by approving a grant, as the host describes it. */
export type AccessTokenConsent = {
  /** The host (its issuer URL). */
  host: string;
  hostDid?: string | null;
  sessionDid: string;
  label: string;
  /** "sign document changes as you; no administration". */
  may: string;
  endsAt: string;
  days: number;
  clientId: string;
  requestedFrom: string;
  requestedAt: string;
  /** "Approve only a code you started yourself in the last 10 minutes." */
  warning: string;
  userCode: string;
};

/** A token just issued: shown once. */
export type AccessTokenIssued = {
  token: string;
  label: string;
  expiresAt: string;
  /** The host's GraphQL endpoint, for the example. */
  graphqlUrl: string;
};

/** Where making a token is. */
export type AccessTokensFlow =
  | { step: "form"; error?: string }
  | { step: "starting" }
  | {
      step: "consent";
      consent: AccessTokenConsent;
      /**
       * `here`: approving signs in this page (a pseudonym); `renown`: the
       * person approves on the host's own page, with Renown.
       */
      approval: "here" | "renown";
      /** Who signs the approval, as the person knows it. */
      signer: string;
      busy?: boolean;
      error?: string;
      /** The identity's key is locked: its password is asked. */
      passwordRequired?: boolean;
    }
  | {
      /** The host's page is open in another tab, for Renown. */
      step: "waiting";
      consent: AccessTokenConsent;
      verificationUrl: string;
    }
  | {
      /**
       * Approved: the token is being collected from the host (`busy`), or
       * could not be yet (`error`), and Collect tries again while the code
       * holds.
       */
      step: "collecting";
      consent: AccessTokenConsent;
      busy?: boolean;
      error?: string;
    }
  | { step: "issued"; issued: AccessTokenIssued };

/** The person's tokens at the switchboard. */
export type AccessTokensList =
  | { status: "loading" }
  | { status: "ready"; rows: readonly AccessTokenRow[] }
  | { status: "error"; message: string }
  | { status: "signed-out" };

/** A token about to be withdrawn. */
export type AccessTokensWithdrawal = {
  row: AccessTokenRow;
  busy?: boolean;
  error?: string;
};

export type AccessTokensProps = {
  /** The switchboard shown. */
  host: string;
  /** Every switchboard that issues tokens: more than one gives a choice. */
  hosts?: readonly string[];
  onHostChange?: (host: string) => void;
  list: AccessTokensList;
  flow?: AccessTokensFlow;
  withdrawal?: AccessTokensWithdrawal;
  /** The most days a token may run (the host's; at most 30). */
  maxDays?: number;
  /**
   * The most characters the label may have at this switchboard: it adds
   * its own name (` · <host>`), and the whole label is at most 64.
   */
  labelMax?: number;
  onNew: () => void;
  onCreate: (request: { label: string; days: number }) => void;
  /** Approves the grant shown; `password` when the key's was asked. */
  onApprove: (options: { password?: string }) => void;
  /** Collects the token of an approved grant again (`collecting`). */
  onCollect?: () => void;
  /** Ends making a token, at any step. */
  onCancel: () => void;
  /** Loads the list again. */
  onRetry: () => void;
  /** Asks to withdraw `row`: the confirmation follows. */
  onWithdraw: (row: AccessTokenRow) => void;
  onConfirmWithdraw: () => void;
  onCancelWithdraw: () => void;
  className?: string;
};

const DEFAULT_MAX_DAYS = 30;
const LABEL_MAX = 64;

const primaryButton =
  "inline-flex items-center gap-x-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-colors hover:hover-effect disabled:disabled-effect";
const secondaryButton =
  "inline-flex items-center gap-x-2 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:hover-effect disabled:disabled-effect";
const destructiveButton =
  "inline-flex shrink-0 items-center gap-x-2 rounded-md border border-border bg-transparent px-3 py-1 text-sm font-medium text-destructive transition-colors hover:hover-effect";
const card =
  "rounded-md border border-border bg-background p-3 text-sm/5 text-foreground shadow-sm";

/** A date as the person reads it. */
export function accessTokenDate(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
}

function dateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
}

function shortDid(did: string): string {
  return did.length > 24 ? `${did.slice(0, 14)}…${did.slice(-6)}` : did;
}

const GRANTS: Record<string, string> = {
  device: "Device code",
  code: "App sign-in",
};

/**
 * A plain http(s) URL a shell reads as it is: a host, an optional port and a
 * path of unreserved characters. No quote, `$`, backtick, `;` or space.
 */
const SHELL_PLAIN_URL =
  /^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?(?:\/[A-Za-z0-9._~%/-]*)?$/;

/** A host session token as switchboards issue them: `phs_<id>_<secret>`. */
const ACCESS_TOKEN_FORMAT = /^phs_[0-9a-f]{32}_[A-Za-z0-9_-]+$/;

/**
 * A request with the token, as a tool would send it, the URL and the token
 * in single quotes; undefined when either is not in the form a switchboard
 * gives (a plain http(s) URL, a `phs_` token): nothing the switchboard wrote
 * is put in a command the person pastes into a shell.
 */
export function accessTokenCurl(issued: {
  token: string;
  graphqlUrl: string;
}): string | undefined {
  if (
    !SHELL_PLAIN_URL.test(issued.graphqlUrl) ||
    !ACCESS_TOKEN_FORMAT.test(issued.token)
  ) {
    return undefined;
  }
  return [
    `curl -X POST '${issued.graphqlUrl}' \\`,
    `  -H 'Authorization: Bearer ${issued.token}' \\`,
    `  -H 'Content-Type: application/json' \\`,
    `  -d '{"query":"{ __typename }"}'`,
  ].join("\n");
}

/** "Label: value"; on a narrow tab the value goes under its label. */
function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}:</dt>
      <dd className="min-w-0 wrap-break-word text-foreground">{value}</dd>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      aria-label={label}
      className={twMerge(secondaryButton, "shrink-0 px-2.5 py-1 text-xs")}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(text)
          .then(() => setCopied(true))
          .catch(() => undefined);
      }}
    >
      <Icon name={copied ? "Check" : "Copy"} size={14} />
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function Alert({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className="flex items-start gap-3 rounded-lg border border-destructive bg-destructive/10 p-4"
      role="alert"
    >
      <Icon
        name="Error"
        size={16}
        className="mt-0.5 shrink-0 text-destructive"
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-destructive">{title}</p>
        {detail && (
          <p className="mt-0.5 text-xs wrap-break-word text-muted-foreground">
            {detail}
          </p>
        )}
        {action}
      </div>
    </div>
  );
}

function NewTokenForm({
  maxDays,
  labelMax,
  error,
  busy,
  onCreate,
  onCancel,
}: {
  maxDays: number;
  labelMax: number;
  error?: string;
  busy: boolean;
  onCreate: AccessTokensProps["onCreate"];
  onCancel: () => void;
}) {
  const id = useId();
  const [label, setLabel] = useState("");
  const [days, setDays] = useState(String(maxDays));
  const parsedDays = Number(days);
  const daysValid =
    Number.isInteger(parsedDays) && parsedDays >= 1 && parsedDays <= maxDays;
  const labelValid = label.trim() !== "" && !label.trim().startsWith("did:");
  return (
    <form
      className={twMerge(card, "flex flex-col gap-3")}
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !daysValid || !labelValid) return;
        onCreate({ label: label.trim(), days: parsedDays });
      }}
    >
      <h3 id={`${id}-title`} className="font-semibold">
        New access token
      </h3>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-label`} className="text-sm font-medium">
          Label
        </label>
        <Input
          id={`${id}-label`}
          value={label}
          maxLength={labelMax}
          placeholder="What uses it, e.g. billing script"
          autoComplete="off"
          disabled={busy}
          onChange={(event) => setLabel(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          At most {labelMax} characters: the switchboard adds its own name.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-days`} className="text-sm font-medium">
          Days
        </label>
        <Input
          id={`${id}-days`}
          type="number"
          inputMode="numeric"
          min={1}
          max={maxDays}
          value={days}
          disabled={busy}
          className="w-24"
          onChange={(event) => setDays(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          {daysValid
            ? `The token ends after ${parsedDays} ${parsedDays === 1 ? "day" : "days"}; at most ${maxDays}.`
            : `A whole number of days from 1 to ${maxDays}.`}
        </p>
      </div>
      {error && (
        <p role="alert" className="text-xs wrap-break-word text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className={primaryButton}
          disabled={busy || !daysValid || !labelValid}
        >
          {busy ? "Asking the switchboard…" : "Continue"}
        </button>
        <button type="button" className={secondaryButton} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ConsentDetails({
  consent,
  signer,
}: {
  consent: AccessTokenConsent;
  signer: string;
}) {
  return (
    <dl className="flex flex-col gap-1">
      <Detail
        label="Switchboard"
        value={
          consent.hostDid
            ? `${consent.host} (${shortDid(consent.hostDid)})`
            : consent.host
        }
      />
      <Detail
        label="Token"
        value={`"${consent.label}" (key ${shortDid(consent.sessionDid)})`}
      />
      <Detail label="May" value={consent.may} />
      <Detail
        label="Ends"
        value={`${accessTokenDate(consent.endsAt)} (${consent.days} ${consent.days === 1 ? "day" : "days"})`}
      />
      <Detail label="Asked by" value={consent.clientId} />
      <Detail
        label="From"
        value={`${consent.requestedFrom}, ${dateTime(consent.requestedAt)}`}
      />
      <Detail label="Code" value={consent.userCode} />
      <Detail label="Approved by" value={signer} />
    </dl>
  );
}

function Consent({
  flow,
  onApprove,
  onCancel,
}: {
  flow: Extract<AccessTokensFlow, { step: "consent" }>;
  onApprove: AccessTokensProps["onApprove"];
  onCancel: () => void;
}) {
  const id = useId();
  const [password, setPassword] = useState("");
  const busy = flow.busy === true;
  const needsPassword = flow.passwordRequired === true;
  return (
    <section
      className={twMerge(card, "flex flex-col gap-3")}
      aria-labelledby={`${id}-title`}
    >
      <h3 id={`${id}-title`} className="font-semibold">
        Approve this token?
      </h3>
      <ConsentDetails consent={flow.consent} signer={flow.signer} />
      <p className="text-xs text-muted-foreground">{flow.consent.warning}</p>
      {flow.approval === "renown" && (
        <div className="flex flex-col gap-2 text-sm">
          <p>
            You sign in with Renown: the switchboard&apos;s own page opens in a
            new tab, where you approve the code with Renown. This page waits for
            it.
          </p>
          <p>
            That works only with a Renown that signs this token&apos;s label,
            &quot;{flow.consent.label}&quot;: the switchboard refuses a
            credential Renown signs under its own label, and the token with it.
            Renown&apos;s page must name this switchboard and this label; check
            both before you sign.
          </p>
          <p>
            What works today: sign out and make the token again, approved by
            this browser&apos;s pseudonym, or open Connect by the sign-in link
            that <code>ph dev</code> or <code>ph vetra</code> prints.
          </p>
        </div>
      )}
      {needsPassword && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-password`} className="text-sm font-medium">
            Password of this computer&apos;s identity
          </label>
          <Input
            id={`${id}-password`}
            type="password"
            autoComplete="current-password"
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
      )}
      {flow.error && (
        <p role="alert" className="text-xs wrap-break-word text-destructive">
          {flow.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primaryButton}
          disabled={busy || (needsPassword && password === "")}
          onClick={() => onApprove(needsPassword ? { password } : {})}
        >
          {busy
            ? "Approving…"
            : flow.approval === "renown"
              ? "Approve with Renown"
              : "Approve"}
        </button>
        <button type="button" className={secondaryButton} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

function Waiting({
  flow,
  onCancel,
}: {
  flow: Extract<AccessTokensFlow, { step: "waiting" }>;
  onCancel: () => void;
}) {
  return (
    <section
      className={twMerge(card, "flex flex-col gap-3")}
      aria-label="Waiting for the approval"
    >
      <h3 className="font-semibold">Approve on the switchboard&apos;s page</h3>
      <p className="text-sm">
        Approve the code <strong>{flow.consent.userCode}</strong> with Renown on
        the page that opened in a new tab. The token shows here once it is
        approved.
      </p>
      <p className="text-sm text-muted-foreground">
        If Renown signs its own label instead of the token&apos;s, the
        switchboard refuses the approval, and this page says why.
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={flow.verificationUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={secondaryButton}
        >
          Open the page again
        </a>
        <button type="button" className={secondaryButton} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

function Collecting({
  flow,
  onCollect,
  onCancel,
}: {
  flow: Extract<AccessTokensFlow, { step: "collecting" }>;
  onCollect?: () => void;
  onCancel: () => void;
}) {
  const busy = flow.busy === true;
  return (
    <section
      className={twMerge(card, "flex flex-col gap-3")}
      aria-label="Collecting the token"
    >
      <h3 className="font-semibold">
        Token &quot;{flow.consent.label}&quot; is approved
      </h3>
      <p className="text-sm">
        {busy
          ? "Collecting the token from the switchboard…"
          : "The switchboard has not handed the token over yet. Collect asks again while the code holds; Cancel drops the approved token."}
      </p>
      {flow.error && (
        <p role="alert" className="text-xs wrap-break-word text-destructive">
          {flow.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!busy && onCollect && (
          <button type="button" className={primaryButton} onClick={onCollect}>
            Collect
          </button>
        )}
        <button type="button" className={secondaryButton} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

function Issued({
  issued,
  onDone,
}: {
  issued: AccessTokenIssued;
  onDone: () => void;
}) {
  const curl = accessTokenCurl(issued);
  return (
    <section
      className={twMerge(card, "flex flex-col gap-3")}
      aria-label="The new token"
    >
      <h3 className="font-semibold">
        Token &quot;{issued.label}&quot; is ready
      </h3>
      <p className="text-sm">
        Copy it now: it is shown only this once. It ends on{" "}
        {accessTokenDate(issued.expiresAt)}. Keep it secret: whoever holds it
        signs document changes as you until then, or until you withdraw it.
      </p>
      <div className="flex flex-wrap items-start gap-2 rounded-md border border-border bg-muted px-3 py-2">
        <code
          className="min-w-0 flex-1 basis-40 font-mono text-xs break-all"
          data-testid="access-token-value"
        >
          {issued.token}
        </code>
        <CopyButton text={issued.token} label="Copy the token" />
      </div>
      {curl ? (
        <>
          <p className="text-sm">Send it as a bearer token, for example:</p>
          <div className="flex flex-wrap items-start gap-2 rounded-md border border-border bg-muted px-3 py-2">
            <pre className="min-w-0 flex-1 basis-40 overflow-x-auto font-mono text-xs">
              {curl}
            </pre>
            <CopyButton text={curl} label="Copy the example" />
          </div>
        </>
      ) : (
        <p className="text-sm">
          Send it as a bearer token (
          <code>Authorization: Bearer &lt;token&gt;</code>) to the
          switchboard&apos;s <code>/graphql</code>. No example is shown: the
          switchboard&apos;s address or the token is not in the form this page
          puts in a shell command.
        </p>
      )}
      <div>
        <button type="button" className={primaryButton} onClick={onDone}>
          Done
        </button>
      </div>
    </section>
  );
}

function TokenRow({
  row,
  onWithdraw,
}: {
  row: AccessTokenRow;
  onWithdraw: (row: AccessTokenRow) => void;
}) {
  return (
    <li className={twMerge(card, "flex flex-wrap items-start gap-3")}>
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold wrap-break-word">{row.label}</h3>
        <dl className="mt-1 flex flex-col">
          <Detail
            label="Grant"
            value={`${GRANTS[row.grant] ?? row.grant}, by ${row.clientId}`}
          />
          <Detail label="Created" value={accessTokenDate(row.createdAt)} />
          <Detail label="Ends" value={accessTokenDate(row.expiresAt)} />
          <Detail label="Last used" value={accessTokenDate(row.lastUsedAt)} />
        </dl>
      </div>
      <button
        type="button"
        className={destructiveButton}
        aria-label={`Withdraw ${row.label}`}
        onClick={() => onWithdraw(row)}
      >
        Withdraw <Icon name="Trash" size={16} />
      </button>
    </li>
  );
}

function TokenList({
  list,
  onRetry,
  onWithdraw,
}: {
  list: AccessTokensList;
  onRetry: () => void;
  onWithdraw: (row: AccessTokenRow) => void;
}) {
  if (list.status === "loading") {
    return (
      <p className="text-sm text-muted-foreground">Loading your tokens…</p>
    );
  }
  if (list.status === "signed-out") {
    return (
      <p className="text-sm">
        Sign in to see the tokens you made on this switchboard.
      </p>
    );
  }
  if (list.status === "error") {
    return (
      <Alert
        title="Couldn't load your tokens"
        detail={list.message}
        action={
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:hover-effect"
          >
            Try again
          </button>
        }
      />
    );
  }
  if (list.rows.length === 0) {
    return (
      <p className="text-sm">
        No access tokens on this switchboard yet. Make one with New token.
      </p>
    );
  }
  return (
    <ul className="flex flex-col items-stretch gap-4">
      {list.rows.map((row) => (
        <TokenRow key={row.id} row={row} onWithdraw={onWithdraw} />
      ))}
    </ul>
  );
}

export function AccessTokens(props: AccessTokensProps) {
  const {
    host,
    hosts,
    onHostChange,
    list,
    flow,
    withdrawal,
    maxDays = DEFAULT_MAX_DAYS,
    labelMax = LABEL_MAX,
    onNew,
    onCreate,
    onApprove,
    onCollect,
    onCancel,
    onRetry,
    onWithdraw,
    onConfirmWithdraw,
    onCancelWithdraw,
    className,
  } = props;
  const id = useId();
  const count = list.status === "ready" ? list.rows.length : undefined;
  // The confirmation keeps its text while it closes.
  const [lastWithdrawal, setLastWithdrawal] = useState(withdrawal);
  if (withdrawal && withdrawal !== lastWithdrawal) {
    setLastWithdrawal(withdrawal);
  }
  const asked = withdrawal ?? lastWithdrawal;
  return (
    <div
      className={twMerge(
        "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-background p-3 text-foreground",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="font-semibold text-foreground">Access Tokens</h2>
          <p className="mt-1 text-sm text-foreground">
            A token lets a tool that signs nothing itself, such as a script or{" "}
            <code>curl</code>, change documents on{" "}
            <code className="break-all">{host}</code> as you. It administers
            nothing, ends within {maxDays} days, and you can withdraw it here at
            any time.
          </p>
        </div>
        {!flow && (
          <button type="button" className={primaryButton} onClick={onNew}>
            <Icon name="Plus" size={14} /> New token
          </button>
        )}
      </div>
      {hosts && hosts.length > 1 && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-host`} className="text-sm font-medium">
            Switchboard
          </label>
          <select
            id={`${id}-host`}
            value={host}
            disabled={flow !== undefined}
            onChange={(event) => onHostChange?.(event.target.value)}
            className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground"
          >
            {hosts.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
      )}
      {(flow?.step === "form" || flow?.step === "starting") && (
        <NewTokenForm
          maxDays={maxDays}
          labelMax={labelMax}
          error={flow.step === "form" ? flow.error : undefined}
          busy={flow.step === "starting"}
          onCreate={onCreate}
          onCancel={onCancel}
        />
      )}
      {flow?.step === "consent" && (
        <Consent flow={flow} onApprove={onApprove} onCancel={onCancel} />
      )}
      {flow?.step === "waiting" && <Waiting flow={flow} onCancel={onCancel} />}
      {flow?.step === "collecting" && (
        <Collecting flow={flow} onCollect={onCollect} onCancel={onCancel} />
      )}
      {flow?.step === "issued" && (
        <Issued issued={flow.issued} onDone={onCancel} />
      )}
      <section aria-labelledby={`${id}-list`} className="flex flex-col gap-2">
        <h4
          id={`${id}-list`}
          className="flex items-baseline gap-2 text-xs font-semibold tracking-wide text-foreground uppercase"
        >
          <span>Your tokens</span>
          {count !== undefined && (
            <span className="font-medium tracking-normal text-muted-foreground normal-case">
              ({count})
            </span>
          )}
        </h4>
        <TokenList list={list} onRetry={onRetry} onWithdraw={onWithdraw} />
      </section>
      <ConnectConfirmationModal
        open={withdrawal !== undefined}
        onOpenChange={(open) => {
          if (!open && !withdrawal?.busy) onCancelWithdraw();
        }}
        header="Withdraw this token?"
        body={
          asked && (
            <div className="flex flex-col gap-2">
              <p>
                &quot;{asked.row.label}&quot; stops working at once: its next
                request is refused. This cannot be undone.
              </p>
              {withdrawal?.error && (
                <p role="alert" className="text-sm text-destructive">
                  {withdrawal.error}
                </p>
              )}
            </div>
          )
        }
        cancelLabel="Cancel"
        continueLabel={withdrawal?.busy ? "Withdrawing…" : "Withdraw"}
        continueDisabled={withdrawal?.busy === true}
        onCancel={onCancelWithdraw}
        onContinue={onConfirmWithdraw}
      />
    </div>
  );
}
