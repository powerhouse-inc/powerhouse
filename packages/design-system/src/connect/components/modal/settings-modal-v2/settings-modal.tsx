import type { ComponentProps } from "react";

import { Icon, Modal } from "#design-system";
import { useState } from "react";
import { twMerge } from "tailwind-merge";

export type SettingsTab = {
  id: string;
  icon?: React.ReactNode;
  label: React.ReactNode;
  content: React.ReactNode | React.ComponentType<any>;
};

type Props = {
  readonly title: React.ReactNode;
  readonly tabs: SettingsTab[];
  defaultTab?: string;
  navFooter?: React.ReactNode;
} & ComponentProps<typeof Modal>;

export function SettingsModal(props: Props) {
  const {
    title,
    overlayProps,
    contentProps,
    onOpenChange,
    tabs,
    defaultTab,
    navFooter,
    ...restProps
  } = props;

  const [selectedTab, setSelectedTab] = useState(defaultTab ?? tabs.at(0)?.id);

  const tabsContent = tabs.map((tab) => {
    const isActive = selectedTab === tab.id;

    return (
      <button
        type="button"
        key={tab.id}
        aria-current={isActive ? "page" : undefined}
        onClick={isActive ? undefined : () => setSelectedTab(tab.id)}
        className={twMerge(
          // A row of tabs on a narrow screen, a 12rem column from `sm` up.
          "flex h-9 shrink-0 items-center gap-x-2 rounded-md px-3 text-left whitespace-nowrap text-foreground sm:w-48 sm:pr-0",
          isActive
            ? "cursor-default bg-accent"
            : "cursor-pointer bg-transparent hover:bg-accent",
        )}
      >
        {tab.icon}
        <span>{tab.label}</span>
      </button>
    );
  });

  const selectedTabContent = tabs.find(
    (tab) => tab.id === selectedTab,
  )?.content;

  const SelectedTabComponent = selectedTabContent;

  return (
    <Modal
      contentProps={{
        ...contentProps,
        // Cap the height to the overlay's usable area (viewport minus the
        // overlay's py-28 = 14rem, py-4 = 2rem on a narrow screen) so the
        // modal never grows past the viewport. Together with min-h-full
        // this pins a definite height, letting inner panels flex-fill and
        // scroll instead of stretching the whole modal.
        className: twMerge(
          "flex max-h-[calc(100dvh-2rem)] min-h-full w-full max-w-4xl flex-col rounded-xl sm:max-h-[calc(100dvh-14rem)]",
          contentProps?.className,
        ),
      }}
      onOpenChange={onOpenChange}
      overlayProps={{
        ...overlayProps,
        className: twMerge("py-4 sm:py-28", overlayProps?.className),
      }}
      {...restProps}
    >
      <div className="flex justify-between rounded-t-xl border-b border-border p-4">
        <h1 className="text-center text-xl font-semibold text-foreground">
          {title}
        </h1>
        <button
          type="button"
          aria-label="Close"
          className="flex size-6 items-center justify-center rounded-md text-foreground outline-none"
          onClick={() => onOpenChange?.(false)}
        >
          <Icon name="XmarkLight" size={24} />
        </button>
      </div>
      {/* Below `sm` the tabs stack above the open one, as a wrapping row;
          from `sm` up they are a column beside it. */}
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <div className="flex shrink-0 flex-col border-b border-border p-3 sm:border-b-0 sm:pt-6">
          <div className="flex flex-wrap gap-1 sm:flex-col sm:flex-nowrap">
            {tabsContent}
          </div>
          {navFooter && (
            <div className="mt-2 border-t border-border pt-2 sm:mt-auto">
              {navFooter}
            </div>
          )}
        </div>
        <div className="m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background sm:m-6">
          {typeof SelectedTabComponent === "function" ? (
            <SelectedTabComponent />
          ) : (
            SelectedTabComponent
          )}
        </div>
      </div>
    </Modal>
  );
}
