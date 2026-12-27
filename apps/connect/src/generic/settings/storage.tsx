import { Icon } from "@powerhousedao/design-system";
import { showPHModal } from "@powerhousedao/reactor-browser";
import { useEffect, useState } from "react";

const formatSize = (bytes: number) =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1)} GB`
    : `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** What Connect keeps in this browser, and a way to clear it. */
export const Storage: React.FC = () => {
  const [usage, setUsage] = useState<number>();
  useEffect(() => {
    let cancelled = false;
    // Absent on insecure pages and in some browsers.
    const { storage } = navigator as { storage?: StorageManager };
    storage?.estimate().then(
      (estimate) => {
        if (!cancelled) setUsage(estimate.usage);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="max-w-2xl">
      <h2 className="hidden text-lg font-semibold text-foreground md:block">
        Storage
      </h2>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        Connect keeps a copy of your drives in this browser
        {usage ? `, about ${formatSize(usage)}` : ""}.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-destructive/40 p-4">
        <div className="min-w-0 flex-1 basis-72 text-sm">
          <h3 className="font-semibold text-foreground">Clear local data</h3>
          <p className="mt-1 text-muted-foreground">
            Deletes everything Connect saved here, including drives that are
            only in this browser and changes that are not sent yet.
          </p>
        </div>
        <button
          type="button"
          className="flex items-center gap-x-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-destructive transition-colors hover:hover-effect"
          onClick={() => showPHModal({ type: "clearStorage" })}
        >
          Clear local data <Icon name="Trash" size={16} />
        </button>
      </div>
    </section>
  );
};
