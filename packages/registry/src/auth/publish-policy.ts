/**
 * Who may publish at all, asked before a package's name is claimed:
 *
 *  - a listed account (admins, release accounts), or
 *  - a wallet the licence service says holds a valid licence;
 *  - under a reserved scope only the accounts named for it (or listed above).
 *
 * Installs and unpublishing don't come through here.
 */
export type PublishPolicyMode = "off" | "report" | "enforce";

export interface PublishPolicyConfig {
  /** `report` only logs what `enforce` would refuse. */
  mode: PublishPolicyMode;
  /** Answers POST {address} with {allowed: boolean}. */
  licenceUrl: string;
  licenceToken: string;
  /** Addresses that need no licence. */
  allow: string[];
  /** Scopes (`@scope`) only `allow` and `reservedAllow` publish under. */
  reservedScopes: string[];
  reservedAllow: string[];
}

/** Null when the account may publish the package, else why not. */
export type PublishPolicy = (
  pkg: string,
  account: string,
) => Promise<string | null>;

export type LicenceCheck = (address: string) => Promise<boolean>;

const ADDRESS = /^0x[0-9a-f]{40}$/;
const WALLET_DID = /^did:pkh:eip155:\d+:(0x[0-9a-f]{40})$/;
const YES_TTL_MS = 60_000;
const MAX_REMEMBERED = 1000;
const TIMEOUT_MS = 5_000;

/** Remembers a yes for a minute; a no is asked again, so a new licence counts at once. */
export function createLicenceCheck(
  config: Pick<PublishPolicyConfig, "licenceUrl" | "licenceToken">,
  deps: {
    fetch?: (url: string, init: RequestInit) => Promise<Response>;
    now?: () => number;
  } = {},
): LicenceCheck {
  const request = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const yes = new Map<string, number>();
  return async (address) => {
    if ((yes.get(address) ?? 0) > now()) return true;
    yes.delete(address);
    const response = await request(config.licenceUrl, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.licenceToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ address }),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`licence check answered ${response.status}`);
    }
    const { allowed } = (await response.json()) as { allowed?: unknown };
    if (typeof allowed !== "boolean") {
      throw new Error("licence check gave no yes or no");
    }
    if (allowed) {
      yes.set(address, now() + YES_TTL_MS);
      if (yes.size > MAX_REMEMBERED) {
        const oldest = yes.keys().next().value;
        if (oldest !== undefined) yes.delete(oldest);
      }
    }
    return allowed;
  };
}

export function createPublishPolicy(
  config: PublishPolicyConfig,
  deps: { licensed?: LicenceCheck; warn?: (message: string) => void } = {},
): PublishPolicy {
  const licensed = deps.licensed ?? createLicenceCheck(config);
  const warn = deps.warn ?? ((message: string) => console.warn(message));

  const refusal = async (
    pkg: string,
    account: string,
  ): Promise<string | null> => {
    const address = WALLET_DID.exec(account.toLowerCase())?.[1];
    if (!address) return "sign in with Renown to publish";
    if (config.allow.includes(address)) return null;
    const scope = pkg.toLowerCase().split("/")[0];
    if (
      config.reservedScopes.includes(scope) &&
      !config.reservedAllow.includes(address)
    ) {
      return `${scope} is reserved; publish under another name`;
    }
    try {
      if (await licensed(address)) return null;
    } catch (err) {
      warn(`[registry] licence check failed: ${String(err)}`);
      return "your licence can't be checked right now; try again later";
    }
    return "publishing needs a valid Vetra Studio licence";
  };

  return async (pkg, account) => {
    if (config.mode === "off") return null;
    const why = await refusal(pkg, account);
    if (!why) return null;
    const report = config.mode === "report";
    // JSON keeps a crafted name from writing log lines of its own
    warn(
      `[registry] publish policy ${report ? "would refuse" : "refused"} ${JSON.stringify(pkg)} by ${JSON.stringify(account)}: ${why}`,
    );
    return report ? null : why;
  };
}

export interface PublishPolicyArgs {
  publishPolicy?: string;
  licenceCheckUrl?: string;
  licenceCheckToken?: string;
  publishAllow?: string;
  reservedScopes?: string;
  reservedAllow?: string;
}

function list(value: string | undefined, shape: RegExp, name: string) {
  const entries = (value ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  const wrong = entries.find((entry) => !shape.test(entry));
  if (wrong) throw new Error(`${name}: "${wrong}" is not valid`);
  return entries;
}

/** Undefined when off. A mistake stops the start: ignored, it would open the registry. */
export function publishPolicyFrom(
  args: PublishPolicyArgs,
): PublishPolicyConfig | undefined {
  const mode = args.publishPolicy?.trim().toLowerCase() || "off";
  if (mode === "off") return undefined;
  if (mode !== "report" && mode !== "enforce") {
    throw new Error(`publish-policy must be off, report or enforce`);
  }
  if (!args.licenceCheckUrl || !args.licenceCheckToken) {
    throw new Error(
      "publish-policy needs --licence-check-url and PH_REGISTRY_LICENCE_CHECK_TOKEN",
    );
  }
  return {
    mode,
    licenceUrl: args.licenceCheckUrl,
    licenceToken: args.licenceCheckToken,
    allow: list(args.publishAllow, ADDRESS, "publish-allow"),
    reservedScopes: list(
      args.reservedScopes,
      /^@[a-z0-9~][a-z0-9._~-]*$/,
      "reserved-scopes",
    ),
    reservedAllow: list(args.reservedAllow, ADDRESS, "reserved-allow"),
  };
}
