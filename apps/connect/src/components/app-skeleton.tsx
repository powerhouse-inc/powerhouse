// Leaf imports, not the `@powerhousedao/connect/{utils,hooks}` barrels: this
// is the first contentful paint and main.tsx loads it BEFORE the runtime
// config is fetched. The barrels re-export modules that read the config at
// module-evaluation (which throws if the config cache isn't warm), so they
// must stay out of this graph.
import { getBasePath } from "../utils/browser.js";
import { getIsEmbedded } from "@powerhousedao/connect-core/embedded";
import {
  ConnectSidebar,
  getProjectLoader,
  HomeScreen,
  LogoAnimation,
} from "@powerhousedao/design-system/connect";
import { initTheme } from "@powerhousedao/reactor-browser";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from "react";
import {
  getMigrationStatus,
  subscribeMigrationStatus,
  type MigrationPhase,
} from "./migration-status.js";
const LOADER_DELAY = 250;

/** Set while a project's shell is prerendered (prerender/shell.tsx): there is
 * no document then, so no meta tag to read, but the render is the project's. */
let prerenderingCustomShell = false;

/** Marks the prerender that follows as a project's own layout (`true`) or
 * Connect's (`false`); the prerender resets it when it is done. */
export function setPrerenderingCustomShell(custom: boolean): void {
  prerenderingCustomShell = custom;
}

/** Set by the build when the project's `_app` replaces Connect's layout:
 * the loading state then shows no Connect chrome, only the loader. The
 * prerendered shell says so too, or a phone shows Connect's sidebar, which
 * collapses to its settings button, until the app has loaded. */
function isCustomShell() {
  if (prerenderingCustomShell) return true;
  return (
    typeof document !== "undefined" &&
    document.querySelector('meta[name="ph-custom-shell"]') !== null
  );
}

const PHASE_LABEL: Record<MigrationPhase, string> = {
  clone: "Backing up local database…",
  dump: "Exporting data from previous version…",
  restore: "Restoring data into the new database…",
};

const MigrationOverlay = () => {
  const status = useSyncExternalStore(
    subscribeMigrationStatus,
    getMigrationStatus,
    () => null,
  );
  if (!status) return null;
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center">
      <div className="rounded-lg bg-card/90 px-6 py-4 text-sm text-foreground shadow-lg">
        <div className="font-medium">Upgrading local database…</div>
        <div className="text-foreground">{PHASE_LABEL[status.phase]}</div>
      </div>
    </div>
  );
};

const Loader = ({ delay = LOADER_DELAY }: { delay?: number }) => {
  const isSSR = typeof window === "undefined";
  const showInitialLoader =
    typeof document !== "undefined" &&
    document.body.getAttribute("data-show-loader") === "true";
  if (!isSSR) {
    initTheme();
  }

  const [showLoading, setShowLoading] = useState(!delay || showInitialLoader);

  useEffect(() => {
    const id = setTimeout(() => {
      setShowLoading(true);
      // Latch it on the body — the same flag the SSR branch below sets, and
      // the one `showInitialLoader` reads on mount. The bootstrap renders this
      // skeleton, then swaps in the config-dependent app whose Suspense
      // fallback is this same component, which remounts it. Without the latch
      // the delay re-arms and the logo blinks out for another `delay` ms at
      // exactly the moment the app is loading.
      document.body.setAttribute("data-show-loader", "true");
    }, delay);

    return () => clearTimeout(id);
  }, []);

  return (
    <div
      className={`skeleton-loader absolute inset-0 z-10 flex items-center justify-center ${showLoading ? "" : "hidden"}`}
    >
      {getProjectLoader() ? (
        // The project's loader brings its own motion and shape.
        <LogoAnimation />
      ) : (
        <div className="animate-pulse overflow-hidden rounded-full shadow-lg motion-reduce:animate-none">
          <LogoAnimation />
        </div>
      )}
      {isSSR ? (
        <script
          dangerouslySetInnerHTML={{
            __html: `setTimeout(() => {
                        document.querySelector('.skeleton-loader')?.classList.remove('hidden');
                        document.body.setAttribute('data-show-loader', 'true');
                    }, ${delay})`,
          }}
        />
      ) : null}
    </div>
  );
};

export const AppSkeleton: React.FC<PropsWithChildren> = (props) => {
  const isSSR = typeof window === "undefined";
  const isHomeScreen = !isSSR && window.location.pathname === getBasePath();
  /* Match Root's behavior: when Connect is rendered inside an embed (e.g. the
   * vetra-studio BUILD iframe), suppress the sidebar during the Suspense
   * fallback so the loading state matches the loaded state. */
  const isEmbedded = !isSSR && getIsEmbedded();
  if (isCustomShell()) {
    return (
      <div className="relative flex h-screen overflow-hidden bg-background">
        {props.children ?? <Loader />}
        <MigrationOverlay />
      </div>
    );
  }
  return (
    <div className="flex h-screen overflow-hidden bg-background max-sm:flex-col-reverse">
      {!isEmbedded && (
        <ConnectSidebar
          className="animate-pulse motion-reduce:animate-none"
          onLogin={undefined}
          onDisconnect={undefined}
          onClickSettings={undefined}
          address={undefined}
        />
      )}
      <HomeScreen
        containerClassName={
          isSSR || !isHomeScreen ? "home-screen hidden" : undefined
        }
        children={props.children ?? null}
      />
      {isSSR ? (
        <script
          dangerouslySetInnerHTML={{
            __html: `
                    const baseEl = document.querySelector('base');
                    const href = baseEl?.getAttribute('href');
                    const basePath = href || '/';
                    if (window.location.pathname === basePath) {
                        document.querySelector('.home-screen')?.classList.remove('hidden')
                    }`,
          }}
        />
      ) : null}
      {!props.children ? <Loader /> : null}
      <MigrationOverlay />
    </div>
  );
};

export default AppSkeleton;
