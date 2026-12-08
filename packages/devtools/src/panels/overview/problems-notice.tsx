import { ArrowRight } from "lucide-react";
import {
  ProblemList,
  ProblemsBox,
  useOpenProblem,
} from "../../project/diagnostics.js";
import { MODULE_KIND_ORDER, MODULE_KINDS } from "../../project/kinds.js";
import { useProjectDiagnostics } from "../../project/provider.js";
import { panelById } from "../../shell/location.js";
import { useShell } from "../../shell/state.js";

/** Every problem no module's checks carry, by kind. Closed until opened, on
 * every visit: the tiles below already say which kinds have them. */
export function ProblemsNotice() {
  const diagnostics = useProjectDiagnostics();
  const { registry, navigate } = useShell();
  const { openKey, toggle } = useOpenProblem();
  if (diagnostics.length === 0) return null;
  return (
    <ProblemsBox
      data-testid="ph-overview-diagnostics"
      title="Project problems"
      diagnostics={diagnostics}
      defaultOpen={false}
    >
      {MODULE_KIND_ORDER.map((kind) => {
        const ofKind = diagnostics.filter((d) => d.kind === kind);
        if (ofKind.length === 0) return null;
        const panel = panelById(registry, MODULE_KINDS[kind].panel);
        return (
          <div
            key={kind}
            data-testid="ph-overview-diagnostics-kind"
            data-kind={kind}
            className="min-w-0 not-first:mt-0.5 not-first:border-t"
          >
            <h4 className="px-3 pt-1.5">
              <button
                type="button"
                data-testid="ph-overview-diagnostics-open"
                title={`Open ${panel.title}`}
                onClick={() => navigate({ panel: panel.id })}
                className="group flex min-h-6 max-w-full cursor-pointer items-center gap-1.5 rounded text-[12px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <panel.icon aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{panel.title}</span>
                <span className="font-mono font-normal tabular-nums">
                  {ofKind.length}
                </span>
                <ArrowRight
                  aria-hidden
                  className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                />
              </button>
            </h4>
            <ProblemList
              diagnostics={ofKind}
              openKey={openKey}
              onToggle={toggle}
            />
          </div>
        );
      })}
    </ProblemsBox>
  );
}
