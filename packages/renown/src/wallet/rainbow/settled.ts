import type { Config } from "wagmi";
import { getAccount, watchAccount } from "wagmi/actions";

type AccountStatus = ReturnType<typeof getAccount>["status"];

const UNSETTLED: readonly AccountStatus[] = ["reconnecting", "connecting"];

/**
 * Wait until wagmi is no longer restoring a saved wallet, so connect() neither
 * opens the picker for a session that is about to come back nor misses one.
 * Gives up after `timeoutMs` and answers with the status it has then.
 */
export function waitUntilSettled(
  config: Config,
  timeoutMs: number,
): Promise<AccountStatus> {
  const status = getAccount(config).status;
  if (!UNSETTLED.includes(status)) return Promise.resolve(status);
  return new Promise((resolve) => {
    const finish = (settled: AccountStatus) => {
      clearTimeout(timer);
      unwatch();
      resolve(settled);
    };
    const unwatch = watchAccount(config, {
      onChange(account) {
        if (!UNSETTLED.includes(account.status)) finish(account.status);
      },
    });
    const timer = setTimeout(
      () => finish(getAccount(config).status),
      timeoutMs,
    );
  });
}
