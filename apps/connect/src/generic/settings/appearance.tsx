import type { HomeScreenItemSize } from "@powerhousedao/design-system/connect";
import { useTheme } from "@powerhousedao/reactor-browser";
import { Monitor, Moon, Sun } from "lucide-react";
import { useHomeTilesPreferences } from "@powerhousedao/connect/hooks";
import { setDriveOrder, useDriveOrder } from "../launcher/drive-order.js";
import { setPhoneDock, usePhoneDock } from "../layout/phone-dock.js";

const THEMES = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
] as const;

const SIZES: Array<{
  value: HomeScreenItemSize;
  label: string;
  /** A square at the size's relative scale. */
  preview: string;
}> = [
  { value: "small", label: "Small", preview: "size-3 rounded-[3px]" },
  { value: "medium", label: "Medium", preview: "size-5 rounded-sm" },
  { value: "large", label: "Large", preview: "size-8 rounded-md" },
];

/**
 * Settings section for how one person sees Connect: the theme, the drive tiles'
 * icon size, and whether each tile names the drive's app. Saved in this
 * browser; changes apply at once.
 */
export const Appearance: React.FC = () => {
  const [preferences, setPreferences] = useHomeTilesPreferences();
  const { theme, isSystem, setTheme } = useTheme();
  const order = useDriveOrder();
  const phoneDock = usePhoneDock();
  return (
    <div className="max-w-2xl space-y-6">
      <h2 className="hidden text-lg font-semibold text-foreground md:block">
        Appearance
      </h2>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-foreground">
          Theme
        </legend>
        <div className="flex flex-wrap gap-2">
          {THEMES.map(({ value, label, Icon }) => {
            const checked = isSystem ? value === "system" : value === theme;
            return (
              <label
                key={value}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm text-foreground transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring ${
                  checked
                    ? "border-foreground bg-muted"
                    : "border-border hover:bg-muted/50"
                }`}
              >
                <input
                  type="radio"
                  name="theme"
                  value={value}
                  checked={checked}
                  onChange={() => setTheme(value)}
                  className="sr-only"
                />
                <Icon size={16} aria-hidden /> {label}
              </label>
            );
          })}
        </div>
      </fieldset>
      {/* Only where it changes something: this is a choice per device. */}
      <label className="flex items-start gap-3 text-sm sm:hidden">
        <input
          type="checkbox"
          role="switch"
          className="mt-0.5"
          checked={phoneDock}
          onChange={(event) => setPhoneDock(event.target.checked)}
        />
        <span>
          <span className="block text-foreground">Dock</span>
          <span className="block text-muted-foreground">
            Connect's menu stays at the bottom, with your drives in a row,
            instead of the row at the top.
          </span>
        </span>
      </label>
      <div>
        <h3 className="text-sm font-semibold text-foreground">Home page</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          How your drives show on the home page. Saved in this browser.
        </p>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm text-foreground">Icon size</legend>
        <div className="flex flex-wrap gap-2">
          {SIZES.map((size) => {
            const checked = preferences.iconSize === size.value;
            return (
              <label
                key={size.value}
                className={`flex size-24 cursor-pointer flex-col items-center justify-end gap-2 rounded-lg border p-3 text-sm text-foreground transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring ${
                  checked
                    ? "border-foreground bg-muted"
                    : "border-border hover:bg-muted/50"
                }`}
              >
                <input
                  type="radio"
                  name="home-icon-size"
                  value={size.value}
                  checked={checked}
                  onChange={() => setPreferences({ iconSize: size.value })}
                  className="sr-only"
                />
                <span className="flex flex-1 items-center" aria-hidden="true">
                  <span
                    className={`block bg-muted-foreground ${size.preview}`}
                  />
                </span>
                {size.label}
              </label>
            );
          })}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          role="switch"
          checked={preferences.showDriveApp}
          onChange={(event) =>
            setPreferences({ showDriveApp: event.target.checked })
          }
        />
        Show the app under the drive name
      </label>
      <div>
        <p className="mb-2 text-sm text-foreground">
          Drive order
          <span className="block text-muted-foreground">
            Drag the drives on the home page, or in the sidebar, to arrange
            them.
          </span>
        </p>
        <button
          type="button"
          disabled={order.length === 0}
          onClick={() => setDriveOrder([])}
          className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:hover-effect disabled:disabled-effect"
        >
          Reset order
        </button>
      </div>
    </div>
  );
};
