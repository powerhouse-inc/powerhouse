import { Sections } from "../../components/section.js";
import { ApiUnavailable } from "../../shell/api-unavailable.js";
import { useDevtoolsInfo } from "../../shell/use-info.js";
import { ModuleKindsSection } from "./module-kinds-section.js";
import { ProblemsNotice } from "./problems-notice.js";
import { ProjectSection } from "./project-section.js";
import { ServicesSection } from "./services-section.js";

export function OverviewPage() {
  const result = useDevtoolsInfo();
  if (result.state === "unavailable") {
    return (
      <div data-testid="ph-overview" data-state="unavailable">
        <ApiUnavailable
          data-testid="ph-overview-unavailable"
          code={result.code}
          message={result.message}
        />
      </div>
    );
  }

  const info = result.state === "ready" ? result.info : null;
  return (
    <div data-testid="ph-overview" data-state={result.state} aria-busy={!info}>
      <Sections>
        <ProblemsNotice />
        <ModuleKindsSection />
        <ServicesSection info={info} />
        <ProjectSection info={info} />
      </Sections>
    </div>
  );
}
