import type { HomeScreenItemSize } from "@powerhousedao/design-system/connect";
import { ThemeSwitch } from "@powerhousedao/design-system/connect";
import { LayoutGrid } from "lucide-react";
import { useHomeTilesPreferences } from "@powerhousedao/connect/hooks";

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
  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-1 text-sm font-semibold text-foreground">Theme</h3>
        <div className="-ml-3">
          <ThemeSwitch horizontal />
        </div>
      </div>
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <LayoutGrid size={16} /> Home page
        </h3>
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
    </div>
  );
};
