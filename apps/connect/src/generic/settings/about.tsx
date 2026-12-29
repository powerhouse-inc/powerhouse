import { connectConfig } from "@powerhousedao/connect/config";
import {
  getGitSha,
  getGitUrl,
  packageJson,
  shortGitSha,
} from "@powerhousedao/connect/utils";
import { CopyButton } from "./copy-button.js";

type Fact = { label: string; value: string; short?: string; href?: string };

function getFacts(): Fact[] {
  const sha = getGitSha();
  const { phCliVersion } = connectConfig;
  return [
    { label: "Connect", value: packageJson.version },
    ...(sha === "unknown"
      ? []
      : [
          {
            label: "Build",
            value: sha,
            short: shortGitSha(sha),
            href: getGitUrl() ?? undefined,
          },
        ]),
    ...(typeof phCliVersion === "string"
      ? [{ label: "CLI", value: phCliVersion }]
      : []),
  ];
}

/** Which Connect this is, ready to paste into a bug report. */
export const About: React.FC = () => {
  const facts = getFacts();
  const report = [
    ...facts.map(({ label, value }) => `${label}: ${value}`),
    `Browser: ${navigator.userAgent}`,
  ].join("\n");
  const dependencies = Object.entries({
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
  }).filter(([name]) => /^(@powerhousedao\/|document-model$)/.test(name));

  return (
    <section className="max-w-2xl">
      <h2 className="mb-1 hidden text-lg font-semibold text-foreground md:block">
        About
      </h2>
      <p className="mb-5 text-sm text-muted-foreground">
        Connect is the hub for your most important documents and processes
        translated into software.
      </p>
      <dl className="mb-5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-6 gap-y-1 text-sm">
        {facts.map(({ label, value, short, href }) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="flex items-center gap-1 text-foreground">
              {href ? (
                <a
                  className="font-mono underline"
                  href={href}
                  target="_blank"
                  rel="noreferrer noopener"
                  title={value}
                >
                  {short ?? value}
                </a>
              ) : (
                <span title={value}>{short ?? value}</span>
              )}
              <CopyButton value={value} label={`Copy ${label} version`} />
            </dd>
          </div>
        ))}
      </dl>
      <CopyButton value={report} label="Copy all for a bug report" showLabel />
      <details className="mt-8 text-sm">
        <summary className="cursor-pointer font-semibold text-foreground">
          Powerhouse packages
        </summary>
        <ul className="mt-2 space-y-1 text-muted-foreground">
          {dependencies.map(([name, version]) => (
            <li key={name} className="flex justify-between gap-4">
              <span className="wrap-anywhere">{name}</span>
              <span>{version}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
};
