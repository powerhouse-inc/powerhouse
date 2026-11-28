import {
  AccessTokens as AccessTokensView,
  type AccessTokenRow,
  type AccessTokensFlow,
  type AccessTokensList,
  type AccessTokensWithdrawal,
} from "@powerhousedao/design-system/connect";
import {
  AccessTokenError,
  useAccessTokens,
  useUser,
  type AccessTokenGrant,
  type AccessTokenHost,
  type AccessTokenService,
} from "@powerhousedao/reactor-browser";
import {
  HOST_SESSION_LABEL_MAX,
  hostSessionAuthority,
  hostSessionLabelRoom,
} from "@powerhousedao/shared/host-tokens";
import { useEffect, useRef, useState } from "react";

/** How long a label may be at `host`: the switchboard adds its own name. */
function labelMaxAt(host: AccessTokenHost): number {
  const authority = hostSessionAuthority(host.issuer);
  return authority
    ? Math.max(1, hostSessionLabelRoom(authority))
    : HOST_SESSION_LABEL_MAX;
}

/**
 * Connect's "Access Tokens" settings tab (F3e part 2): the person's host
 * session tokens at a switchboard this Connect is configured for, a new one
 * made by the switchboard's device grant and approved here, and Withdraw.
 * Shown only where such a switchboard issues them (`useAccessTokens`).
 */
export const AccessTokens: React.FC = () => {
  const service = useAccessTokens();
  const [chosen, setChosen] = useState<AccessTokenHost>();
  if (!service || service.hosts.length === 0) {
    return (
      <p className="p-3 text-sm text-foreground">
        No switchboard this Connect works with issues access tokens.
      </p>
    );
  }
  const host =
    chosen && service.hosts.includes(chosen) ? chosen : service.hosts[0];
  // One switchboard at a time: another starts afresh.
  return (
    <AccessTokensTab
      key={host.issuer}
      service={service}
      host={host}
      onHostChange={setChosen}
    />
  );
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const reasonOf = (error: unknown) =>
  error instanceof AccessTokenError ? error.reason : undefined;

type Consent = Extract<AccessTokensFlow, { step: "consent" }>;

function AccessTokensTab({
  service,
  host,
  onHostChange,
}: {
  service: AccessTokenService;
  host: AccessTokenHost;
  onHostChange: (host: AccessTokenHost) => void;
}) {
  // Who is signed in: the list is read again when it changes.
  const address = useUser()?.address;
  const [list, setList] = useState<AccessTokensList>({ status: "loading" });
  const [flow, setFlow] = useState<AccessTokensFlow>();
  const [withdrawal, setWithdrawal] = useState<AccessTokensWithdrawal>();
  const grant = useRef<AccessTokenGrant>(undefined);
  /** The consent the grant was shown with: kept while it is collected. */
  const shown = useRef<Consent>(undefined);
  const waiting = useRef<AbortController>(undefined);

  // Bumped to read the list again: after a token is issued or withdrawn.
  const [reads, setReads] = useState(0);
  const load = () => setReads((count) => count + 1);

  useEffect(() => {
    let current = true;
    service.list(host).then(
      (rows) => {
        if (current) setList({ status: "ready", rows });
      },
      (error: unknown) => {
        if (!current) return;
        setList(
          reasonOf(error) === "signed-out"
            ? { status: "signed-out" }
            : { status: "error", message: messageOf(error) },
        );
      },
    );
    return () => {
      current = false;
    };
  }, [service, host, address, reads]);

  // A wait for the switchboard's page ends with the tab.
  useEffect(() => () => waiting.current?.abort(), []);

  const endFlow = () => {
    waiting.current?.abort();
    waiting.current = undefined;
    const asked = grant.current;
    grant.current = undefined;
    // A grant whose token was not shown is dropped: denied while pending,
    // its session withdrawn once approved.
    if (asked && flow && flow.step !== "issued") void service.cancel(asked);
    setFlow(undefined);
  };

  const issued = (
    token: Awaited<ReturnType<AccessTokenService["collect"]>>,
  ): AccessTokensFlow => ({
    step: "issued",
    issued: {
      token: token.token,
      label: token.label,
      expiresAt: token.expiresAt,
      graphqlUrl: host.graphqlUrl,
    },
  });

  const onCreate = async (request: { label: string; days: number }) => {
    setFlow({ step: "starting" });
    try {
      const started = await service.start(host, request);
      grant.current = started;
      setFlow({
        step: "consent",
        consent: started.consent,
        approval: service.approval() === "renown" ? "renown" : "here",
        signer: service.signer() ?? "",
      });
    } catch (error) {
      setFlow({ step: "form", error: messageOf(error) });
    }
  };

  /**
   * Approved: the token is collected until it comes or the code ends (the
   * service polls with backoff). The grant, and its device code, stay for
   * Collect when it fails.
   */
  const collectApproved = (asked: AccessTokenGrant, consent: Consent) => {
    waiting.current?.abort();
    const abort = new AbortController();
    waiting.current = abort;
    setFlow({ step: "collecting", consent: consent.consent, busy: true });
    void service
      .collect(asked, { wait: true, signal: abort.signal })
      .then((token) => {
        if (abort.signal.aborted) return;
        grant.current = undefined;
        setFlow(issued(token));
        load();
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        setFlow({
          step: "collecting",
          consent: consent.consent,
          error: messageOf(error),
        });
      });
  };

  const onCollect = () => {
    const asked = grant.current;
    const consent = shown.current;
    if (!asked || !consent || flow?.step !== "collecting") return;
    collectApproved(asked, consent);
  };

  const onApprove = (options: { password?: string }) => {
    const asked = grant.current;
    if (!asked || flow?.step !== "consent") return;
    const consent: Consent = flow;
    shown.current = consent;
    if (consent.approval === "renown") {
      // From the click itself: a page opened later would be blocked.
      window.open(asked.verificationUrl, "_blank", "noopener,noreferrer");
      setFlow({
        step: "waiting",
        consent: consent.consent,
        verificationUrl: asked.verificationUrl,
      });
      const abort = new AbortController();
      waiting.current = abort;
      void service
        .collect(asked, { wait: true, signal: abort.signal })
        .then((token) => {
          grant.current = undefined;
          setFlow(issued(token));
          load();
        })
        .catch((error: unknown) => {
          if (abort.signal.aborted) return;
          grant.current = undefined;
          setFlow({ step: "form", error: messageOf(error) });
        });
      return;
    }
    setFlow({ ...consent, busy: true, error: undefined });
    void (async () => {
      try {
        await service.approve(asked, options);
      } catch (error) {
        const reason = reasonOf(error);
        // Approved already (an answer that got lost): collect, not approve.
        if (reason === "already-approved") {
          collectApproved(asked, consent);
          return;
        }
        setFlow({
          ...consent,
          busy: false,
          error: messageOf(error),
          passwordRequired:
            consent.passwordRequired === true ||
            reason === "password-required" ||
            reason === "wrong-password",
        });
        return;
      }
      collectApproved(asked, consent);
    })();
  };

  const onConfirmWithdraw = async () => {
    if (!withdrawal) return;
    const { row } = withdrawal;
    setWithdrawal({ row, busy: true });
    try {
      await service.withdraw(host, row.id);
      setWithdrawal(undefined);
      load();
    } catch (error) {
      setWithdrawal({ row, error: messageOf(error) });
    }
  };

  return (
    <AccessTokensView
      host={host.issuer}
      hosts={service.hosts.map((option) => option.issuer)}
      onHostChange={(issuer) => {
        const next = service.hosts.find((option) => option.issuer === issuer);
        if (next) onHostChange(next);
      }}
      list={list}
      flow={flow}
      withdrawal={withdrawal}
      labelMax={labelMaxAt(host)}
      onNew={() => setFlow({ step: "form" })}
      onCreate={(request) => void onCreate(request)}
      onApprove={onApprove}
      onCollect={onCollect}
      onCancel={endFlow}
      onRetry={() => {
        setList({ status: "loading" });
        load();
      }}
      onWithdraw={(row: AccessTokenRow) => setWithdrawal({ row })}
      onConfirmWithdraw={() => void onConfirmWithdraw()}
      onCancelWithdraw={() => setWithdrawal(undefined)}
    />
  );
}
