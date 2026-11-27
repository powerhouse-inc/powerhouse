import type { RegistryPackage } from "@powerhousedao/shared/registry";
import type { AccessTokenConsent, AccessTokenRow } from "./access-tokens.js";

export const mockPackages: RegistryPackage[] = [
  {
    name: "@uniswap/lp-tools",
    documentTypes: ["@uniswap/lp-tools"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "LP Management Tools",
      description:
        "Tools for managing liquidity positions across multiple AMMs with impermanent loss tracking.",
      category: "DeFi",
      publisher: {
        name: "@uniswap",
        url: "https://uniswap.org/",
      },
    },
  },
  {
    name: "@chainlink/oracle-integrations",
    documentTypes: ["@chainlink/oracle-integrations"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "Oracle Integration Pack",
      description:
        "Seamless integration with Chainlink oracles for price feeds and external data.",
      category: "Infrastructure",
      publisher: {
        name: "@chainlink",
        url: "https://chain.link/",
      },
    },
  },
  {
    name: "@sky-ph/rwa",
    documentTypes: ["@sky-ph/rwa"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "RWA Reporting Package",
      description:
        "The real world assets portfolio reporting package for the sky ecosystem.",
      category: "Finance",
      publisher: {
        name: "@powerhousedao",
        url: "https://www.powerhouse.inc/",
      },
    },
  },
  {
    name: "@powerhousedao/builder-tools",
    documentTypes: ["@powerhousedao/builder-tools"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "Builder Tooling",
      description:
        "The real world assets portfolio reporting package for the sky ecosystem.",
      category: "Finance",
      publisher: {
        name: "@powerhousedao",
        url: "https://www.powerhouse.inc/",
      },
    },
  },
  {
    name: "@makerdao/governance-toolkit",
    documentTypes: ["@makerdao/governance-toolkit"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "Governance Toolkit",
      description:
        "A comprehensive toolkit for managing decentralized governance proposals, voting, and delegation.",
      category: "Governance",
      publisher: {
        name: "@makerdao",
        url: "https://makerdao.com/",
      },
    },
  },
  {
    name: "@aave/lending-analytics",
    documentTypes: ["@aave/lending-analytics"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "Lending Analytics Suite",
      description:
        "Advanced analytics and reporting tools for DeFi lending protocols with real-time monitoring.",
      category: "DeFi",
      publisher: {
        name: "@aave",
        url: "https://aave.com/",
      },
    },
  },
  {
    name: "@compound/treasury-manager",
    documentTypes: ["@compound/treasury-manager"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "Treasury Manager",
      description:
        "Streamlined treasury management for DAOs with multi-sig support and spending proposals.",
      category: "Finance",
      publisher: {
        name: "@compound",
        url: "https://compound.finance/",
      },
    },
  },
  {
    name: "@openzeppelin/security-suite",
    documentTypes: ["@openzeppelin/security-suite"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "Security Audit Suite",
      description:
        "Automated security scanning and vulnerability detection for smart contracts.",
      category: "Security",
      publisher: {
        name: "@openzeppelin",
        url: "https://openzeppelin.com/",
      },
    },
  },
  {
    name: "@ens/domain-manager",
    documentTypes: ["@ens/domain-manager"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "ENS Domain Manager",
      description:
        "Manage ENS domains, subdomains, and records with an intuitive interface.",
      category: "Identity",
      publisher: {
        name: "@ens",
        url: "https://ens.domains/",
      },
    },
  },
  {
    name: "@gnosis/safe-extensions",
    documentTypes: ["@gnosis/safe-extensions"],
    path: "/stub-path",
    status: "available",
    manifest: {
      name: "Safe Extensions Pack",
      description:
        "Extended functionality for Gnosis Safe including batch transactions and recurring payments.",
      category: "Wallets",
      publisher: {
        name: "@gnosis",
        url: "https://gnosis-safe.io/",
      },
    },
  },
];

export const mockDocumentModelEditorOptions = [
  { label: "V1", value: "document-model-editor" },
  { label: "V2", value: "document-model-editor-v2" },
];

export const mockAccessTokenHost = "https://switchboard.example.com";

export const mockAccessTokenRows: AccessTokenRow[] = [
  {
    id: "3f9c1a2b7d4e4f60a1b2c3d4e5f60718",
    // The label asked, then the switchboard's own name, as a host makes it.
    label: "billing script · switchboard.example.com",
    grant: "device",
    clientId: "connect",
    createdAt: "2026-11-02T09:14:00.000Z",
    expiresAt: "2026-12-02T09:14:00.000Z",
    lastUsedAt: "2026-11-26T17:40:00.000Z",
  },
  {
    id: "7a01bb34c9d84e1f9e2d3c4b5a697887",
    label: "Claude · switchboard.example.com",
    grant: "code",
    clientId: "Claude",
    createdAt: "2026-11-20T12:00:00.000Z",
    expiresAt: "2026-12-20T12:00:00.000Z",
    lastUsedAt: null,
  },
];

export const mockAccessTokenConsent: AccessTokenConsent = {
  host: mockAccessTokenHost,
  hostDid: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
  sessionDid: "did:key:zDnaeWz9yPcoAx2VsUu1QX3gCm4y6Ux3P9fQ8HHdeiL1oPtpV",
  label: "billing script · switchboard.example.com",
  may: "sign document changes as you; no administration",
  endsAt: "2026-12-27T18:00:00.000Z",
  days: 30,
  clientId: "connect",
  requestedFrom: "203.0.113.7",
  requestedAt: "2026-11-27T18:00:00.000Z",
  warning: "Approve only a code you started yourself in the last 10 minutes.",
  userCode: "WXYZ-BCDF",
};
