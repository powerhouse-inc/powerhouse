import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import type {
  AccessTokenRow,
  AccessTokensFlow,
  AccessTokensWithdrawal,
} from "./access-tokens.js";
import { AccessTokens } from "./access-tokens.js";
import {
  mockAccessTokenConsent as consent,
  mockAccessTokenHost as HOST,
  mockAccessTokenRows as rows,
} from "./mocks.js";

const noop = () => {};

const meta: Meta<typeof AccessTokens> = {
  title: "Connect/Components/Modal/SettingsModalV2/Access Tokens",
  component: AccessTokens,
  args: {
    host: HOST,
    onNew: noop,
    onCreate: noop,
    onApprove: noop,
    onCancel: noop,
    onRetry: noop,
    onWithdraw: noop,
    onConfirmWithdraw: noop,
    onCancelWithdraw: noop,
  },
  decorators: [
    (Story) => (
      <div className="flex h-dvh flex-col bg-background">
        <Story />
      </div>
    ),
  ],
};

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: { list: { status: "ready", rows: [] } },
};

export const List: Story = {
  args: { list: { status: "ready", rows } },
};

export const Loading: Story = {
  args: { list: { status: "loading" } },
};

export const SignedOut: Story = {
  args: { list: { status: "signed-out" } },
};

export const Creating: Story = {
  args: { list: { status: "ready", rows }, flow: { step: "form" } },
};

export const Consent: Story = {
  args: {
    list: { status: "ready", rows },
    flow: {
      step: "consent",
      consent,
      approval: "here",
      signer: "Anonymous 0x1a2b…9f3c, this browser's pseudonym",
    },
  },
};

export const ConsentWithRenown: Story = {
  args: {
    list: { status: "ready", rows },
    flow: {
      step: "consent",
      consent,
      approval: "renown",
      signer: "0x1a2b…9f3c, signed in with Renown",
    },
  },
};

export const ConsentLockedKey: Story = {
  args: {
    list: { status: "ready", rows },
    flow: {
      step: "consent",
      consent,
      approval: "here",
      signer: "Anonymous 0x1a2b…9f3c, this computer's pseudonym",
      passwordRequired: true,
    },
  },
};

export const WaitingForRenown: Story = {
  args: {
    list: { status: "ready", rows },
    flow: {
      step: "waiting",
      consent,
      verificationUrl: `${HOST}/oauth/device?user_code=WXYZ-BCDF`,
    },
  },
};

export const Collecting: Story = {
  args: {
    list: { status: "ready", rows },
    flow: { step: "collecting", consent, busy: true },
  },
};

export const CollectFailed: Story = {
  args: {
    list: { status: "ready", rows },
    onCollect: noop,
    flow: {
      step: "collecting",
      consent,
      error: `${HOST} cannot be reached: Failed to fetch`,
    },
  },
};

export const ShownOnce: Story = {
  args: {
    list: { status: "ready", rows },
    flow: {
      step: "issued",
      issued: {
        // Obviously no real token: a real one's secret is 43 characters,
        // which secret scanners match.
        token: "phs_00000000000000000000000000000000_EXAMPLE-not-a-real-token",
        label: "billing script",
        expiresAt: "2026-12-27T18:00:00.000Z",
        graphqlUrl: `${HOST}/graphql`,
      },
    },
  },
};

export const Withdrawing: Story = {
  args: { list: { status: "ready", rows }, withdrawal: { row: rows[0] } },
};

export const WithdrawingBusy: Story = {
  args: {
    list: { status: "ready", rows },
    withdrawal: { row: rows[0], busy: true },
  },
};

export const ListError: Story = {
  name: "Error",
  args: {
    list: {
      status: "error",
      message: `${HOST} cannot be reached: Failed to fetch`,
    },
  },
};

export const ApprovalRefused: Story = {
  args: {
    list: { status: "ready", rows },
    flow: {
      step: "consent",
      consent,
      approval: "here",
      signer: "Anonymous 0x1a2b…9f3c, this browser's pseudonym",
      error:
        "The switchboard refused the approval: the code has expired. Start again with New token.",
    },
  },
};

export const TwoSwitchboards: Story = {
  args: {
    hosts: [HOST, "http://localhost:4001"],
    list: { status: "ready", rows },
  },
};

/** The flow end to end, against a stand-in switchboard. */
export const Interactive: Story = {
  args: { list: { status: "ready", rows } },
  render: function Render(args) {
    const [held, setHeld] = useState<AccessTokenRow[]>(rows);
    const [flow, setFlow] = useState<AccessTokensFlow>();
    const [withdrawal, setWithdrawal] = useState<AccessTokensWithdrawal>();
    return (
      <AccessTokens
        {...args}
        host={HOST}
        onRetry={noop}
        list={{ status: "ready", rows: held }}
        flow={flow}
        withdrawal={withdrawal}
        onNew={() => setFlow({ step: "form" })}
        onCreate={({ label, days }) =>
          setFlow({
            step: "consent",
            consent: { ...consent, label, days },
            approval: "here",
            signer: "Anonymous 0x1a2b…9f3c, this browser's pseudonym",
          })
        }
        onApprove={() => {
          if (flow?.step !== "consent") return;
          setFlow({
            step: "issued",
            issued: {
              token: `phs_${crypto.randomUUID().replaceAll("-", "")}_example`,
              label: flow.consent.label,
              expiresAt: flow.consent.endsAt,
              graphqlUrl: `${HOST}/graphql`,
            },
          });
        }}
        onCancel={() => setFlow(undefined)}
        onWithdraw={(row) => setWithdrawal({ row })}
        onCancelWithdraw={() => setWithdrawal(undefined)}
        onConfirmWithdraw={() => {
          if (!withdrawal) return;
          setHeld((all) => all.filter((row) => row.id !== withdrawal.row.id));
          setWithdrawal(undefined);
        }}
      />
    );
  },
};
