import { useAcceptedCookies } from "@powerhousedao/connect/hooks";
import { getConnectPluginUi } from "@powerhousedao/connect-core/plugins";
import { getRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import { ENSAvatar } from "@powerhousedao/design-system/connect";
import { logout } from "@powerhousedao/reactor-browser";
import { useOpenRenownLogin } from "../hooks/use-renown-login.js";
import { usePerson } from "../hooks/use-person.js";
import { CopyButton } from "./copy-button.js";

const BUTTON =
  "rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:hover-effect";

function SignedOut() {
  const openLogin = useOpenRenownLogin();
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4">
      <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">
        Sign in with Renown to open shared drives and to have your changes carry
        your name.
      </p>
      <button
        type="button"
        onClick={openLogin}
        className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-colors hover:hover-effect"
      >
        Sign in
      </button>
    </div>
  );
}

function SignedIn(props: NonNullable<ReturnType<typeof usePerson>>) {
  const { address, name, avatarUrl, profileUrl } = props;
  const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border p-4">
      <ENSAvatar address={address} avatarUrl={avatarUrl} size="48px" />
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate font-semibold text-foreground">
          {name ?? short}
        </p>
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          <span title={address}>{short}</span>
          <CopyButton value={address} label="Copy address" />
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {profileUrl && (
          <a
            href={profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={BUTTON}
          >
            View on Renown
          </a>
        )}
        <button type="button" onClick={() => void logout()} className={BUTTON}>
          Sign out
        </button>
      </div>
    </div>
  );
}

/** The choice the cookie banner asks for, where it can be changed later. */
function Privacy() {
  const [{ analytics }, setAcceptedCookies] = useAcceptedCookies();
  return (
    <section className="mt-8">
      <h3 className="mb-2 text-sm font-semibold text-foreground">Privacy</h3>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          role="switch"
          className="mt-0.5"
          checked={analytics}
          onChange={(event) => {
            const { checked } = event.target;
            setAcceptedCookies((cookies) => ({
              ...cookies,
              analytics: checked,
            }));
          }}
        />
        <span>
          <span className="block text-foreground">Analytics cookies</span>
          <span className="block text-muted-foreground">
            Help improve Connect by sharing how you use it.
          </span>
        </span>
      </label>
    </section>
  );
}

/** Who is signed in, and what they share. */
export const Account: React.FC = () => {
  const person = usePerson();
  // As the banner: only where a plugin asks for consent.
  const asksConsent =
    getConnectPluginUi().consent &&
    getRuntimeConfig().connect.app?.cookieBanner !== false;
  return (
    <section className="max-w-2xl">
      <h2 className="mb-5 hidden text-lg font-semibold text-foreground md:block">
        Account
      </h2>
      {person ? <SignedIn {...person} /> : <SignedOut />}
      {asksConsent && <Privacy />}
    </section>
  );
};
