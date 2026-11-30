import { themes as prismThemes } from "prism-react-renderer";
import type { Config, PluginConfig } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";
import type { Options as DocsPluginOptions } from "@docusaurus/plugin-content-docs";

const EDIT_URL =
  "https://github.com/powerhouse-inc/powerhouse/edit/main/apps/academy/";

/** docs-next, the next docs, which ph-cli also ships to coding agents. Only
 * `docusaurus start` with ACADEMY_DOCS_NEXT=true serves it: `docusaurus build`
 * sets NODE_ENV to production, so no build contains it. */
const DOCS_NEXT =
  process.env.NODE_ENV === "development" &&
  process.env.ACADEMY_DOCS_NEXT === "true";

const docsNextPlugin: PluginConfig = [
  "@docusaurus/plugin-content-docs",
  {
    id: "docs-next",
    path: "docs-next",
    routeBasePath: "docs-next",
    editUrl: EDIT_URL,
    showLastUpdateTime: false,
    showLastUpdateAuthor: false,
    // index.md has no number prefix, so it would sort after the sections, and
    // the folders have no category metadata, so "01-get-started" would show as
    // "get-started".
    async sidebarItemsGenerator({ defaultSidebarItemsGenerator, ...args }) {
      const items = await defaultSidebarItemsGenerator(args);
      const isIndex = (item: (typeof items)[number]) =>
        item.type === "doc" && item.id === "index";
      return [
        ...items.filter(isIndex),
        ...items.filter((item) => !isIndex(item)),
      ].map((item) =>
        item.type === "category"
          ? {
              ...item,
              label: (item.label[0].toUpperCase() + item.label.slice(1))
                .split("-")
                .join(" "),
            }
          : item,
      );
    },
  } satisfies DocsPluginOptions,
];

const config: Config = {
  title: "Powerhouse Academy",
  tagline: "Get started with the Powerhouse ecosystem",
  favicon: "img/vetra-icon.svg",

  stylesheets: [
    "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
  ],

  // Umami analytics (self-hosted). data-domains counts only the production
  // host, so the dev/staging deploys and local `docusaurus start` stay out.
  scripts: [
    {
      src: "https://umami.monitoring.vetra.io/script.js",
      defer: true,
      "data-website-id": "5a9bd03e-f330-4fa1-8087-b0475030f365",
      "data-domains": "academy.vetra.io",
      "data-do-not-track": "true",
      "data-exclude-search": "true",
      "data-performance": "true",
    },
  ],

  future: {
    v4: true,
  },

  // Set the production url of your site here
  url: "https://academy.vetra.io",
  // Set the /<baseUrl>/ pathname under which your site is served
  // For GitHub pages deployment, it is often '/<projectName>/'
  baseUrl: "/",

  // GitHub pages deployment config.
  // If you aren't using GitHub pages, you don't need these.
  organizationName: "", // Usually your GitHub org/user name.
  projectName: "", // Usually your repo name.

  onBrokenLinks: "throw",
  deploymentBranch: "gh-pages",
  trailingSlash: false,
  onBrokenAnchors: "ignore",

  // Even if you don't use internationalization, you can use this field to set
  // useful metadata like html lang. For example, if your site is Chinese, you
  // may want to replace "en" with "zh-Hans".
  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },

  markdown: {
    hooks: {
      onBrokenMarkdownLinks: "warn",
    },
  },

  presets: [
    [
      "classic",
      {
        docs: {
          routeBasePath: "/",
          sidebarPath: "./sidebars.ts",
          editUrl: EDIT_URL,
          showLastUpdateTime: false,
          showLastUpdateAuthor: false,
        },
        theme: {
          customCss: "./src/css/custom.css",
        },
        blog: false,
        sitemap: {
          changefreq: "weekly",
          priority: 0.5,
          ignorePatterns: ["/tags/**"],
          filename: "sitemap.xml",
        },
      } satisfies Preset.Options,
    ],
  ],

  plugins: [
    [
      "@docusaurus/plugin-content-docs",
      {
        id: "learn",
        path: "learn",
        routeBasePath: "learn",
        sidebarPath: "./sidebarsLearn.ts",
        editUrl: EDIT_URL,
        showLastUpdateTime: false,
        showLastUpdateAuthor: false,
      },
    ],
    ...(DOCS_NEXT ? [docsNextPlugin] : []),
    [
      "@docusaurus/plugin-client-redirects",
      {
        // Agent-first reorg: BuilderEnvironment became the new Get Started,
        // and the old manual Get Started moved into the Build track.
        redirects: [
          // BuilderEnvironment -> Get Started (pages that stayed in Get Started)
          ...["VetraStudio", "VetraCloud"].map((slug) => ({
            from: `/academy/MasteryTrack/BuilderEnvironment/${slug}`,
            to: `/academy/GetStarted/${slug}`,
          })),
          // BuilderEnvironment / Get Started -> Build/GettingStartedBuilding
          // (these pages later moved into the Build track)
          ...[
            "VetraDrive",
            "Prerequisites",
            "CreateAPackageWithVetra",
            "BuilderTools",
          ].flatMap((slug) => [
            {
              from: `/academy/MasteryTrack/BuilderEnvironment/${slug}`,
              to: `/academy/Build/GettingStartedBuilding/${slug}`,
            },
            {
              from: `/academy/GetStarted/${slug}`,
              to: `/academy/Build/GettingStartedBuilding/${slug}`,
            },
          ]),
          // The custom-scalar guide replaced the document-engineering scalar page.
          {
            from: "/academy/Reference/EditorsUI/CreateCustomScalars",
            to: "/academy/Build/DocumentModelCreation/CustomScalars",
          },
          // Old manual Get Started -> Build track (Manual Todo tutorial)
          ...[
            "ExploreDemoPackage",
            "CreateNewPowerhouseProject",
            "DefineToDoListDocumentModel",
            "ImplementOperationReducers",
            "WriteDocumentModelTests",
            "BuildToDoListEditor",
          ].map((slug) => ({
            from: `/academy/GetStarted/${slug}`,
            to: `/academy/Build/ManualTodoTutorial/${slug}`,
          })),
        ],
        // Phase-2 sidebar cleanup: Reference grouping + Example use-cases folded into Build.
        createRedirects(existingPath: string) {
          // Learn moved out of the docs into its own section at /learn.
          if (existingPath === "/learn") return ["/academy/Learn/Overview"];
          if (existingPath.startsWith("/learn/"))
            return [existingPath.replace("/learn/", "/academy/Learn/")];
          if (existingPath.startsWith("/academy/Reference/APIReferences/"))
            return [
              existingPath.replace(
                "/academy/Reference/APIReferences/",
                "/academy/APIReferences/",
              ),
            ];
          if (existingPath.startsWith("/academy/Reference/ComponentLibrary/"))
            return [
              existingPath.replace(
                "/academy/Reference/ComponentLibrary/",
                "/academy/ComponentLibrary/",
              ),
            ];
          if (existingPath === "/academy/Reference/Cookbook")
            return ["/academy/Cookbook"];
          if (existingPath === "/academy/Reference/Glossary")
            return ["/academy/Glossary"];
          if (existingPath === "/academy/Reference/LLMDocs")
            return ["/academy/LLMDocs"];
          if (existingPath.startsWith("/academy/Build/ExampleUsecases/"))
            return [
              existingPath.replace(
                "/academy/Build/ExampleUsecases/",
                "/academy/ExampleUsecases/",
              ),
              existingPath.replace(
                "/academy/Build/ExampleUsecases/",
                "/academy/MasteryTrack/ExampleUsecases/",
              ),
            ];
          return undefined;
        },
      },
    ],
  ],

  themeConfig: {
    // Replace with your project's social card
    image: "img/docusaurus-social-card.jpg",
    algolia: {
      appId: "2P4JJIQAAV",
      apiKey: "63c2ee4d1a752c0b1b18c37ee584c911",
      indexName: "staging-powerhouse",
      contextualSearch: true,
    },
    navbar: {
      title: "",
      // Brand is rendered by the swizzled src/theme/Navbar/Logo (icon + wordmark).
      logo: {
        alt: "Vetra",
        src: "img/vetra-icon.svg",
        srcDark: "img/vetra-icon.svg",
        href: "/",
      },
      items: [
        {
          type: "docSidebar",
          sidebarId: "academySidebar",
          label: "Docs",
          position: "left",
        },
        {
          type: "docSidebar",
          docsPluginId: "learn",
          sidebarId: "learnSidebar",
          label: "Learn",
          position: "left",
        },
        ...(DOCS_NEXT
          ? [
              {
                type: "docSidebar",
                docsPluginId: "docs-next",
                sidebarId: "defaultSidebar",
                label: "Docs next",
                position: "left" as const,
              },
            ]
          : []),
        {
          href: "https://storybook.powerhouse.academy/",
          label: "Storybook",
          position: "right",
        },
        {
          href: "https://github.com/powerhouse-inc/powerhouse",
          label: "GitHub",
          position: "right",
        },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "Docs",
          items: [
            {
              label: "Learn the Powerhouse stack",
              to: "/learn",
            },
            {
              label: "Powerhouse Architecture",
              to: "academy/Reference/Architecture/PowerhouseArchitecture",
            },
            {
              label: "Cookbook",
              to: "academy/Lookup/Cookbook",
            },
          ],
        },
        {
          title: "Community",
          items: [
            {
              label: "Discord",
              href: "https://discord.gg/pwQJwgaQKd",
            },
            {
              label: "X",
              href: "https://x.com/PowerhouseDAO",
            },
          ],
        },
        {
          title: "More",
          items: [
            {
              label: "GitHub",
              href: "https://github.com/powerhouse-inc",
            },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} Powerhouse, Inc.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      magicComments: [
        // Default highlight
        {
          className: "theme-code-block-highlighted-line",
          line: "highlight-next-line",
          block: { start: "highlight-start", end: "highlight-end" },
        },
        // Green for additions
        {
          className: "code-block-added-line",
          line: "added-line",
          block: { start: "added-start", end: "added-end" },
        },
        // Red for deletions
        {
          className: "code-block-removed-line",
          line: "removed-line",
          block: { start: "removed-start", end: "removed-end" },
        },
      ],
    },
    tableOfContents: {
      minHeadingLevel: 2,
      maxHeadingLevel: 5,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
