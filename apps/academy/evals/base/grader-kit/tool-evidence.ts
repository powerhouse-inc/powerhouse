import { existsSync, readFileSync, writeFileSync } from "node:fs";

type Event = {
  server: string;
  tool: string;
  args?: {
    id?: string;
    documentId?: string;
    actions?: { type: string; input?: Record<string, unknown> }[];
  };
  ok: boolean;
  documentId?: string;
};
type Requirement = {
  document: string;
  action: string;
  inputs: Record<string, string>[];
  create: boolean;
  exact?: boolean;
};

// Used only when the user explicitly requests tool use. A successful read,
// a write to another document or a command containing a tool name is no proof.
export function matchesWrite(events: Event[], rule: Requirement) {
  const calls = events.filter((call) => call.server === "reactor-mcp");
  if (
    rule.create &&
    !calls.some(
      (call) =>
        call.ok &&
        call.tool === "createDocument" &&
        call.documentId === rule.document,
    )
  )
    return false;
  const writes = calls.filter(
    (call) =>
      call.tool === "addActions" &&
      (call.documentId ?? call.args?.documentId ?? call.args?.id) ===
        rule.document,
  );
  const actions = writes
    .filter((call) => call.ok)
    .flatMap((call) => call.args?.actions ?? []);
  if (rule.exact && actions.length !== rule.inputs.length) return false;
  // Match each expected payload once, even when IDs were reused.
  return rule.inputs.every((input) => {
    const index = actions.findIndex(
      (a) =>
        a.type === rule.action &&
        Object.entries(input).every(([key, value]) => a.input?.[key] === value),
    );
    if (index < 0) return false;
    actions.splice(index, 1);
    return true;
  });
}

export function requireWrite(rule: Requirement) {
  const log = "/logs/verifier/tool-events.jsonl";
  if (!existsSync(log)) {
    // Harbor exports the agent trajectory after the in-container verifier
    // exits. summary.ts completes this check or invalidates a missing trace.
    writeFileSync("/logs/verifier/pending-tool.json", JSON.stringify(rule));
    return;
  }
  const events = readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  if (!matchesWrite(events, rule))
    throw new Error(
      "No matching successful reactor-mcp write on " + rule.document,
    );
}

// Harbor's ATIF client may return structured JSON, a text block or a JSON
// string. A plain error or an echoed command is never positive evidence.
function readResponse(raw: any, depth = 0): any {
  if (!raw || depth > 6) return;
  if (typeof raw === "string") {
    try {
      return readResponse(JSON.parse(raw), depth + 1);
    } catch {
      return;
    }
  }
  if (Array.isArray(raw))
    return raw.map((part) => readResponse(part, depth + 1)).find(Boolean);
  if (raw.isError || raw.is_error) return;
  if (typeof raw.documentId === "string") return raw;
  return readResponse(
    raw.structuredContent ?? raw.content ?? raw.text,
    depth + 1,
  );
}

export function trajectoryEvents(trajectory: any): Event[] {
  const steps: any[] = trajectory?.steps ?? [];
  const results = steps.flatMap((step) => step.observation?.results ?? []);
  return steps.flatMap((step) =>
    (step.tool_calls ?? []).flatMap((call: any) => {
      const tool = /^mcp__reactor-mcp__(createDocument|addActions)$/.exec(
        call.function_name,
      )?.[1];
      if (!tool || !call.tool_call_id) return [];
      const result = results.find(
        (r) => r.source_call_id === call.tool_call_id,
      );
      const data = readResponse(result);
      const ok =
        !!data?.documentId &&
        (tool === "createDocument"
          ? data.success !== false
          : data.success === true);
      return [
        {
          server: "reactor-mcp",
          tool,
          args: call.arguments,
          ok,
          documentId: data?.documentId,
        },
      ];
    }),
  );
}
