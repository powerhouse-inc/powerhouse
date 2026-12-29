export interface ResolveSwitchboardEndpointOptions {
  // Explicit Switchboard GraphQL endpoint. When set, used directly.
  switchboardUrl?: string;
  // Renown base URL to ask for a switchboard endpoint when none is explicit.
  baseUrl?: string;
  // Max time (ms) to wait for the discovery probe before falling back to REST.
  timeoutMs?: number;
}

// Legacy Renown instances accept the connection but never respond to the
// discovery request; without a bound, `fetch` hangs and blocks startup.
const DEFAULT_DISCOVERY_TIMEOUT_MS = 3000;

// Shape returned by the Renown app's `/api/switchboard` discovery endpoint.
interface DiscoveryResponse {
  endpoint?: string;
}

// Resolve the Switchboard GraphQL endpoint: explicit `switchboardUrl` wins,
// else discover via `{baseUrl}/api/switchboard`; undefined means use REST.
export async function resolveSwitchboardEndpoint(
  options: ResolveSwitchboardEndpointOptions,
): Promise<string | undefined> {
  return (await discoverSwitchboard(options)).endpoint;
}

/**
 * {@link resolveSwitchboardEndpoint}, and whether Renown answered: `answered`
 * is false when no endpoint came back because nothing answered (a network
 * failure, the timeout, a 5xx), true when Renown answered and named none (an
 * older or self-hosted Renown without the endpoint).
 */
export async function discoverSwitchboard(
  options: ResolveSwitchboardEndpointOptions,
): Promise<{ endpoint?: string; answered: boolean }> {
  const { switchboardUrl, baseUrl, timeoutMs } = options;

  if (switchboardUrl) {
    return { endpoint: switchboardUrl, answered: true };
  }

  if (!baseUrl) {
    return { answered: false };
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    timeoutMs ?? DEFAULT_DISCOVERY_TIMEOUT_MS,
  );

  let answered = false;
  try {
    const url = new URL("/api/switchboard", baseUrl);
    const response = await fetch(url, {
      method: "GET",
      signal: controller.signal,
    });
    answered = response.status < 500;
    if (!response.ok) {
      return { answered };
    }
    const body = (await response.json()) as DiscoveryResponse;
    return body.endpoint ? { endpoint: body.endpoint, answered } : { answered };
  } catch {
    // Old Renown instances never answer (or lack the endpoint); the abort
    // timeout rejects here so we fall back to the REST flow instead of hanging.
    return { answered };
  } finally {
    clearTimeout(timeout);
  }
}
