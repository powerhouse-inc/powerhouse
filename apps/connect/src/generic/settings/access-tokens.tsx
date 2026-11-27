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
import { useEffect, useRef, useState } from "react";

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
    // A grant nobody approved is dropped where the switchboard lets it.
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

  const onApprove = (options: { password?: string }) => {
    const asked = grant.current;
    if (!asked || flow?.step !== "consent") return;
    const consent: Consent = flow;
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
        const token = await service.collect(asked);
        grant.current = undefined;
        setFlow(issued(token));
        load();
      } catch (error) {
        const reason = reasonOf(error);
        setFlow({
          ...consent,
          busy: false,
          error: messageOf(error),
          passwordRequired:
            consent.passwordRequired === true ||
            reason === "password-required" ||
            reason === "wrong-password",
        });
      }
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
      onNew={() => setFlow({ step: "form" })}
      onCreate={(request) => void onCreate(request)}
      onApprove={onApprove}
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
