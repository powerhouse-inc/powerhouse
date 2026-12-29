import { Icon } from "#design-system";
import { initTheme } from "@powerhousedao/reactor-browser";
import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import type { Meta, StoryObj } from "@storybook/react";
import { fn } from "@storybook/test";
import type { ComponentPropsWithoutRef } from "react";
import { ConnectTooltipProvider } from "../tooltip/tooltip.js";
import { SidebarItem } from "./sidebar-item.js";
import { ConnectSidebar } from "./sidebar.js";
import { SidebarAddDriveItem } from "./sidebar-add-drive-item.js";

type Args = ComponentPropsWithoutRef<typeof ConnectSidebar> & {
  drives?: DocumentDriveDocument[];
};

const meta: Meta<Args> = {
  title: "Connect/Components/Sidebar",
  component: ConnectSidebar,
};

export default meta;
type Story = StoryObj<Args>;

const user = {
  address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
} as const;

const Wrapper = (args: Args) => {
  initTheme();
  return (
    <ConnectTooltipProvider>
      <div className="relative h-screen">
        <ConnectSidebar
          {...args}
          headerContent={
            <div className="flex h-full items-center">
              <Icon name="ConnectSmall" size={24} />
            </div>
          }
        >
          <SidebarItem title="My Local Drive" />
          <SidebarItem title="Shared Documents" />
          <SidebarItem title="Project Files" active={true} />
          <SidebarAddDriveItem />
        </ConnectSidebar>
      </div>
    </ConnectTooltipProvider>
  );
};

export const Expanded: Story = {
  render: Wrapper,
  args: {
    onLogin: fn(),
    onDisconnect: fn(),
    profileUrl: DEFAULT_RENOWN_URL,
  },
};

export const WithLoggedInUser: Story = {
  render: Wrapper,
  args: {
    address: user.address,
    // implent an storybook action here
    onLogin: fn(),
    onDisconnect: fn(),
    profileUrl: `${DEFAULT_RENOWN_URL}/profile/${user.address}`,
  },
};
