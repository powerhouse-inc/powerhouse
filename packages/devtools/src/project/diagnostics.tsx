import {
  ChevronRight,
  CircleX,
  Folder,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import type { ProjectDiagnostic, ProjectModuleKind } from "../api.js";
import { Tag } from "../components/status.js";
import { Prose } from "../components/text.js";
import { cn } from "../lib/cn.js";
import type { DataAttributes } from "../lib/data-attributes.js";
import { CopyPrompt } from "./copy-prompt.js";
import { diagnosticPrompt } from "./diagnostic-prompt.js";
import { MODULE_KINDS } from "./kinds.js";
import { FileLink } from "./open-in-editor.js";
import { useProjectDiagnostics, useProjectRoot } from "./provider.js";

type Severity = ProjectDiagnostic["severity"];

const SEVERITY: Record<
  Severity,
  { Icon: LucideIcon; className: string; one: string; many: string }
> = {
  error: {
    Icon: CircleX,
    className: "text-destructive",
    one: "error",
    many: "errors",
  },
  warning: {
    Icon: TriangleAlert,
    className: "text-warning",
    one: "warning",
    many: "warnings",
  },
};

/** The folder of the module a file is in: `ledger` for
 * `document-models/ledger/index.ts`. */
const moduleFolder = (file: string) => file.split(/[\\/]/)[1] || file;

const problemKey = ({ kind, code, file, message }: ProjectDiagnostic) =>
  [kind, code, file, message].join("\n");

/** Which problem is open: at most one in a box. */
export function useOpenProblem() {
  const [openKey, setOpenKey] = useState<string>();
  const toggle = (key: string) =>
    setOpenKey((current) => (current === key ? undefined : key));
  return { openKey, toggle };
}

function Tally({ diagnostics }: { diagnostics: readonly ProjectDiagnostic[] }) {
  return (
    <span className="ml-auto flex shrink-0 items-center gap-2.5 text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">
      {(["error", "warning"] as const).map((severity) => {
        const count = diagnostics.filter(
          (diagnostic) => diagnostic.severity === severity,
        ).length;
        if (count === 0) return null;
        const { Icon, className, one, many } = SEVERITY[severity];
        return (
          <span key={severity} className="inline-flex items-center gap-1">
            <Icon aria-hidden className={cn("size-3", className)} />
            {count}
            <span className="sr-only"> {count === 1 ? one : many}</span>
          </span>
        );
      })}
    </span>
  );
}

/** A box that says how many problems there are and opens to them. */
export function ProblemsBox({
  title,
  diagnostics,
  defaultOpen,
  children,
  bodyClassName,
  className,
  ...data
}: {
  title: string;
  diagnostics: readonly ProjectDiagnostic[];
  defaultOpen: boolean;
  children: ReactNode;
  bodyClassName?: string;
  className?: string;
} & DataAttributes) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  return (
    <section
      {...data}
      data-open={open}
      className={cn(
        "min-w-0 rounded-lg border bg-background text-[13px]",
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
        className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-left outline-none hover:bg-foreground/3 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ChevronRight
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
        <span className="min-w-0 truncate font-medium">{title}</span>
        <Tally diagnostics={diagnostics} />
      </button>
      {open && (
        <div
          id={bodyId}
          className={cn("min-w-0 border-t py-0.5", bodyClassName)}
        >
          {children}
        </div>
      )}
    </section>
  );
}

/** One line per problem: its message and its module's folder. Opening one
 * shows its fix, file and code, and the prompt to copy. */
export function ProblemList({
  diagnostics,
  openKey,
  onToggle,
}: {
  diagnostics: readonly ProjectDiagnostic[];
  openKey: string | undefined;
  onToggle: (key: string) => void;
}) {
  return (
    <ul className="flex min-w-0 flex-col">
      {diagnostics.map((diagnostic) => {
        const key = problemKey(diagnostic);
        return (
          <ProblemRow
            key={key}
            diagnostic={diagnostic}
            open={openKey === key}
            onToggle={() => onToggle(key)}
          />
        );
      })}
    </ul>
  );
}

function ProblemRow({
  diagnostic,
  open,
  onToggle,
}: {
  diagnostic: ProjectDiagnostic;
  open: boolean;
  onToggle: () => void;
}) {
  const root = useProjectRoot();
  const detailId = useId();
  const { severity, message, repair, file, code } = diagnostic;
  const { Icon, className, one } = SEVERITY[severity];
  return (
    <li
      data-testid="ph-problem"
      data-severity={severity}
      data-open={open}
      className="min-w-0"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        title={open ? undefined : message}
        onClick={onToggle}
        className="grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto_auto] items-start gap-x-2.5 px-3 py-1.5 text-left leading-5 outline-none hover:bg-foreground/3 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <Icon
          role="img"
          aria-label={one}
          className={cn("mt-[3px] size-3.5", className)}
        />
        <span
          data-testid="ph-problem-message"
          className={cn(
            "min-w-0",
            open ? "col-span-2 max-w-[80ch] break-words" : "truncate",
          )}
        >
          <Prose text={message} />
        </span>
        {file && !open && (
          <Tag
            data-testid="ph-problem-folder"
            title={file}
            className="max-w-28 font-mono @lg/main:max-w-50"
          >
            <Folder aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{moduleFolder(file)}</span>
          </Tag>
        )}
        <ChevronRight
          aria-hidden
          className={cn(
            "col-start-4 mt-[4px] size-3 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
      </button>
      {open && (
        <div id={detailId} className="min-w-0 px-3 pb-2.5 pl-9">
          <dl className="grid max-w-[80ch] grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[12px] text-muted-foreground">
            {repair && (
              <>
                <dt className="font-medium text-foreground">Fix</dt>
                <dd className="min-w-0 break-words">
                  <Prose text={repair} />
                </dd>
              </>
            )}
            {file && (
              <>
                <dt className="font-medium text-foreground">File</dt>
                <dd className="min-w-0">
                  <FileLink
                    file={file}
                    className="text-[11.5px] break-all whitespace-normal! hover:text-foreground"
                  />
                </dd>
              </>
            )}
            {code && (
              <>
                <dt className="font-medium text-foreground">Code</dt>
                <dd className="min-w-0 font-mono text-[11px]">{code}</dd>
              </>
            )}
          </dl>
          <CopyPrompt
            prompt={diagnosticPrompt(diagnostic, root)}
            className="mt-2"
          />
        </div>
      )}
    </li>
  );
}

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

/** A kind's problems above its page, open while one is an error. */
export function KindDiagnostics({
  kind,
  className,
}: {
  kind: ProjectModuleKind;
  className?: string;
}) {
  const diagnostics = useProjectDiagnostics(kind);
  const { openKey, toggle } = useOpenProblem();
  if (diagnostics.length === 0) return null;
  return (
    <ProblemsBox
      data-testid="ph-kind-diagnostics"
      data-kind={kind}
      title={`${capitalize(MODULE_KINDS[kind].noun)} problems`}
      diagnostics={diagnostics}
      defaultOpen={diagnostics.some(({ severity }) => severity === "error")}
      bodyClassName="max-h-52 overflow-y-auto"
      className={className}
    >
      <ProblemList
        diagnostics={diagnostics}
        openKey={openKey}
        onToggle={toggle}
      />
    </ProblemsBox>
  );
}
