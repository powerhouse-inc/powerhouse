import { Analytics } from "./analytics.js";
import { OpenPanel } from "./openpanel.js";
import { getConnectRouter, Router } from "./router.js";

import { connectConfig } from "@powerhousedao/connect/config";
import { SentryProvider } from "../context/sentry-provider.js";
import {
  DocumentEditorDebugTools,
  initLaunchQueueFileHandling,
  followThemeOnPage,
  initOpenFromPush,
  serviceWorkerManager,
} from "@powerhousedao/connect/utils";
import { useEditorPreloader, useTheme } from "@powerhousedao/reactor-browser";
import { lazy, Suspense, useEffect } from "react";
import { BadgeTotal } from "./badge-total.js";
import { ToastContainer } from "../services/toast.js";
import { MissingModelBanner } from "./missing-model-banner.js";
import { OpenFileUploadList } from "./open-file-upload-list.js";
import { PackageInstallPrompt } from "./package-install-prompt.js";
import { RenownWalletProviders } from "./renown-wallet-providers.js";

// Its AI and MCP packages load only when the assistant is on.
const ConnectReactorChatFab = lazy(() =>
  import("./reactor-chat.js").then((m) => ({
    default: m.ConnectReactorChatFab,
  })),
);

export const App = () => {
  useTheme(); // keeps the OS-preference change listener active
  useEditorPreloader(); // warms editor chunks during idle time

  // refresh page on vite preload error due to outdated chunks — but only when
  // the failing dynamic import is one of Connect's own chunks. External
  // dynamic imports (e.g. the package manager loading a package from the
  // configured CDN) should let the error propagate so the caller can surface
  // it; reloading here drops any open state and hides the real failure.
  useEffect(() => {
    const handlePreloadError = (event: Event) => {
      const payload = (event as Event & { payload?: unknown }).payload;
      const message =
        payload instanceof Error
          ? payload.message
          : typeof payload === "string"
            ? payload
            : "";
      const failedUrl = message.match(/https?:\/\/[^\s"']+/)?.[0];

      if (failedUrl && !failedUrl.startsWith(window.location.origin)) {
        console.debug(
          `[Connect] Skipping reload — vite:preloadError for off-origin URL: ${failedUrl}`,
        );
        return;
      }

      console.log("Outdated chunks detected, reloading page...");
      window.location.reload();
    };

    window.addEventListener("vite:preloadError", handlePreloadError);

    return () => {
      window.removeEventListener("vite:preloadError", handlePreloadError);
    };
  }, []);

  useEffect(() => {
    if (import.meta.env.MODE === "development") {
      window.documentEditorDebugTools = new DocumentEditorDebugTools();
    } else if (connectConfig.offline) {
      serviceWorkerManager.registerServiceWorker(false);
    } else {
      // Offline disabled — drop any worker a previous offline build left running.
      void serviceWorkerManager.unregisterAll();
    }
  }, []);

  // Files the OS opens with the installed PWA (manifest file_handlers).
  // launchQueue buffers launches until a consumer registers, so nothing is lost
  // by wiring it on mount; a no-op where the API doesn't exist.
  useEffect(() => {
    initLaunchQueueFileHandling();
  }, []);

  // The page behind the app, and the bars around it on a phone.
  useEffect(() => followThemeOnPage(), []);

  // A click on a push notification, while Connect is open.
  useEffect(
    () => initOpenFromPush((href) => getConnectRouter().history.push(href)),
    [],
  );

  return (
    <SentryProvider>
      <RenownWalletProviders>
        <ToastContainer position="bottom-right" />
        {connectConfig.aiAssistantEnabled && (
          <Suspense name="ReactorChat" fallback={null}>
            <ConnectReactorChatFab />
          </Suspense>
        )}
        <MissingModelBanner />
        <Router />
        <BadgeTotal />
        <OpenFileUploadList />
        <PackageInstallPrompt />
        <Analytics />
        <OpenPanel />
      </RenownWalletProviders>
    </SentryProvider>
  );
};
