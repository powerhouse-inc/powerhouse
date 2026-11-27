import { Icon } from "#design-system";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
// @ts-expect-error - json file needs { with: "json" } but storybook doesn't support it
import mockPackageJson from "../../../utils/mocks/mock-package-json.json";
import { About } from "./about.js";
import { AccessTokens } from "./access-tokens.js";
import { DangerZone } from "./danger-zone.js";
import { DefaultEditor } from "./default-editor.js";
import {
  mockAccessTokenHost,
  mockAccessTokenRows,
  mockDocumentModelEditorOptions,
} from "./mocks.js";
import { PackageManagerWrapper } from "./package-manager/package-manager.stories.js";
import { SettingsModal } from "./settings-modal.js";

const meta: Meta<typeof SettingsModal> = {
  title: "Connect/Components/Modal/SettingsModalV2",
  component: SettingsModal,
};

export default meta;
type Story = StoryObj<typeof meta>;
const tabs = [
  {
    id: "package-manager",
    icon: <Icon name="PackageManager" size={12} />,
    label: "Package Manager",
    content: () => {
      return <PackageManagerWrapper />;
    },
  },
  {
    id: "default-editors",
    icon: <Icon name="Edit" size={12} />,
    label: "Default Editors",
    content() {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      const [editor, setEditor] = React.useState(
        mockDocumentModelEditorOptions[0].value,
      );
      return (
        <DefaultEditor
          documentModelEditor={editor}
          setDocumentModelEditor={setEditor}
          documentModelEditorOptions={mockDocumentModelEditorOptions}
        />
      );
    },
  },
  {
    id: "access-tokens",
    icon: <Icon name="Lock" size={12} />,
    label: "Access Tokens",
    content() {
      return (
        <AccessTokens
          host={mockAccessTokenHost}
          list={{ status: "ready", rows: mockAccessTokenRows }}
          onNew={() => {}}
          onCreate={() => {}}
          onApprove={() => {}}
          onCancel={() => {}}
          onRetry={() => {}}
          onWithdraw={() => {}}
          onConfirmWithdraw={() => {}}
          onCancelWithdraw={() => {}}
        />
      );
    },
  },
  {
    id: "danger-zone",
    icon: <Icon name="Danger" size={12} className="text-destructive" />,
    label: <span className="text-destructive">Danger Zone</span>,
    content() {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      const [drives, setDrives] = React.useState([
        {
          header: {
            id: "1",
            name: "Drive 1",
          },
        } as DocumentDriveDocument,
        {
          header: {
            id: "2",
            name: "Drive 2",
          },
        } as DocumentDriveDocument,
      ]);
      return (
        <DangerZone
          drives={drives}
          onDeleteDrive={(drive) => {
            setDrives((drives) =>
              drives.filter((d) => d.header.id !== drive.header.id),
            );
          }}
          onClearStorage={() => setDrives([])}
        />
      );
    },
  },
  {
    id: "about",
    icon: <Icon name="QuestionSquare" size={12} />,
    label: "About",
    content() {
      return <About packageJson={mockPackageJson} />;
    },
  },
];
export const Primary: Story = {
  args: {
    open: true,
    title: "Settings",
    tabs,
  },
  decorators: [
    (Story) => (
      <div className="h-dvh bg-background">
        <Story />
      </div>
    ),
  ],
  render: function Wrapper(args) {
    return (
      // @ts-expect-error - storybook doesn't support the type
      <SettingsModal {...args} />
    );
  },
};
