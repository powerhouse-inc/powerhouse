import { Icon } from "#design-system";
import type { Meta, StoryObj } from "@storybook/react";
import { HomeScreenItem } from "./home-screen-item.js";

const meta = {
  title: "Connect/Components/Home Screen Item",
  component: HomeScreenItem,
} satisfies Meta<typeof HomeScreenItem>;

export default meta;

type Story = StoryObj<typeof meta>;

const Template: Story = {
  args: {
    title: "Frank Inc.",
    icon: <Icon name="Drive" />,
    description: "Contributor App",
  },
  decorators: [
    (Story) => (
      <div className="grid h-48 w-96 place-items-center bg-background">
        <Story />
      </div>
    ),
  ],
};

const TemplateShareable: Story = {
  args: {
    title: "Frank Inc.",
    icon: <Icon name="Drive" />,
    description: "Contributor App",
    shareable: true,
  },
  decorators: [
    (Story) => (
      <div className="grid h-48 w-96 place-items-center bg-background">
        <Story />
      </div>
    ),
  ],
};

export const Default: Story = {
  ...Template,
};

export const Shareable: Story = {
  ...TemplateShareable,
};

const TemplateLongName: Story = {
  args: {
    title:
      "This is a very long drive name that should be truncated when displayed in the UI",
    icon: <Icon name="Drive" />,
    description: "Contributor App",
  },
  decorators: [
    (Story) => (
      <div className="grid h-48 w-96 place-items-center bg-background">
        <Story />
      </div>
    ),
  ],
};

export const LongName: Story = {
  ...TemplateLongName,
};

/** The tile sizes a person picks in Connect's Appearance settings. */
const sizeStory = (size: "medium" | "large"): Story => ({
  args: {
    title: "Frank Inc.",
    icon: <Icon name="Drive" />,
    size,
  },
  decorators: [
    (Story) => (
      <div className="grid h-72 w-96 place-items-center bg-background">
        <Story />
      </div>
    ),
  ],
});

export const Medium: Story = sizeStory("medium");

export const Large: Story = sizeStory("large");

export const LargeLetterFallback: Story = {
  ...sizeStory("large"),
  args: { title: "Frank Inc.", size: "large" },
};
