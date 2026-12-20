import type { z } from "zod";
import type {
  ReactorContext,
  DocumentRegistry,
  AnyRegistry,
} from "../integrations/powerhouse/types.js";

/**
 * Utility type: infer the TypeScript type from a Zod config schema.
 * Use in implementation projects for type-strict config access:
 *
 * ```ts
 * const configSchema = z.object({ port: z.number().default(3000) });
 * type MyConfig = InferConfig<typeof configSchema>;
 * // MyConfig = { port: number }
 * ```
 */
export type InferConfig<T extends z.ZodType> = z.infer<T>;

// ── Logging ───────────────────────────────────────────────────────

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(msg: string, ...args: unknown[]): void;
  info(msg: string, ...args: unknown[]): void;
  warn(msg: string, ...args: unknown[]): void;
  error(msg: string, ...args: unknown[]): void;
  level: LogLevel;
}

/**
 * A key-value store for CLI-managed state.
 * Backed by `{workdir}/.ph/{cli-name}/` on disk, or in-memory for testing.
 */
export interface WorkdirStore {
  /** Resolved absolute working directory. */
  getWorkdir(): string;
  /** Path to the local config file: `{workdir}/.ph/{cliName}.config.local.json`. */
  getLocalConfigPath(): string;
  /** Absolute path to `{workdir}/.ph/{cliName}/{path}`. When path is omitted, returns the store root. */
  getStoreFolder(path?: string): string;
  /** Load a JSON file from the store. Throws if filename doesn't end with `.json`. */
  loadJsonObject<T>(filename: string, fallback: T): Promise<T>;
  /** Write a JSON file to the store (atomic write with temp file). */
  storeJsonObject(filename: string, value: unknown): Promise<void>;
  /** Shorthand for loadJsonObject on the local config file. */
  loadLocalConfig<T>(fallback: T): Promise<T>;
  /** Shorthand for storeJsonObject on the local config file. */
  storeLocalConfig(value: unknown): Promise<void>;
}

// ── Framework events ──────────────────────────────────────────────

/**
 * Payload map for framework-emitted events. Registry generic narrows
 * `powerhouse:*` payloads to registered document types.
 *
 * User code registered via declaration merging can extend this interface
 * (or just emit/on with arbitrary string keys; those fall through to the
 * `unknown` overload).
 */
export interface PhClintEvents<R extends DocumentRegistry = AnyRegistry> {
  "powerhouse:ready": { driveId: string };
  "powerhouse:document:changed": {
    changeType: "updated";
    documents: Array<R[keyof R & string]["document"]>;
  };
  "powerhouse:document:created": {
    documentId: string;
    documentType: keyof R & string;
  };
  "powerhouse:document:deleted": { documentId: string };
  /** The agent's signer can now sign (see `ReactorContext.writes`). */
  "powerhouse:writes:ready": Record<string, never>;
}

/**
 * Overloaded emit function: typed for framework-emitted events, fallback
 * `unknown` payload for any other event string.
 */
export type EmitFn<R extends DocumentRegistry = AnyRegistry> = {
  <K extends keyof PhClintEvents<R>>(event: K, data: PhClintEvents<R>[K]): void;
  (event: string, data?: unknown): void;
};

/**
 * Overloaded listener registration: typed handler for framework events,
 * fallback `unknown` payload for any other event string.
 */
export type OnFn<R extends DocumentRegistry = AnyRegistry> = {
  <K extends keyof PhClintEvents<R>>(
    event: K,
    handler: (data: PhClintEvents<R>[K]) => void,
  ): void;
  (event: string, handler: (data?: unknown) => void): void;
};

/**
 * Context passed to command execute functions.
 * Provides access to workdir, workspace, resolved config, and optional runtime services.
 */
export interface CommandContext<
  TConfig = Record<string, unknown>,
  R extends DocumentRegistry = AnyRegistry,
> {
  /** The resolved working directory — where the user/agent collaborate on data. */
  workdir: string;
  /** Key-value store for CLI-managed state at {workdir}/.ph/{cli-name}/. */
  workspace: WorkdirStore;
  config: TConfig;
  /** Write progressive output during command execution (raw — no trailing newline added). */
  stdout: (text: string) => void;
  /** Structured logger — level controlled by --verbose flag or RunOptions.logLevel. */
  log?: Logger;
  routine?: Routine;
  processes?: ProcessManager;
  services?: ServiceManager;
  /**
   * The control channel of the running Cli this command runs beside (typed in
   * a second terminal): what the Cli holds in its process is reached with
   * `callControl(serving, method)`. Absent in the running Cli itself, and
   * when none runs.
   */
  serving?: import("@powerhousedao/host-core/control-channel").ControlRecord;
  emit?: EmitFn<R>;
  on?: OnFn<R>;
  /** Folder operations on the agent's personal drive. Available when a personal drive is configured. */
  folders?: import("../integrations/powerhouse/types.js").FolderOperations;
  /** Lazy reactor accessor — returns the ReactorContext or undefined if not configured. */
  reactor?: () => Promise<ReactorContext<R> | undefined>;
  /**
   * True when the run's reactor is the one `RunOptions.reactor` supplies (a
   * host runner's attach to a switchboard): `reactor()` then reaches that
   * switchboard, in a one-shot command too.
   */
  reactorAttached?: boolean;
  /** Lazy agent accessor — returns the AgentProvider or undefined if not configured. */
  agent?: () => Promise<AgentProvider | undefined>;
  /**
   * Run a bounded subprocess, routing each output line through `stdout()`.
   * Convenience wrapper around `processes.run()` with auto-wired `onOutput`.
   */
  runProcess: (
    command: string,
    opts?: Omit<ProcessRunOptions, "onOutput">,
  ) => Promise<{ success: boolean; output: string }>;
  /**
   * Aborted when the run of this command is cancelled: the caller of a
   * command that runs in a running instance pressed Ctrl-C, or went away.
   * Absent when the command runs in the process that was started for it.
   */
  signal?: AbortSignal;
  /**
   * Who sent the command, when it runs in a running instance for a caller in
   * another process ({@link Command.needs}). Absent otherwise. `process.cwd()`,
   * the terminal and the environment are the instance's then; the caller's
   * are here.
   */
  caller?: CommandCaller;
  /**
   * What was piped to the command: the caller's stdin, read to its end.
   * Undefined when stdin is a terminal. A command that calls it declares
   * {@link Command.stdin}; in a running instance it rejects otherwise, since
   * the caller's input was not sent along.
   */
  readStdin?: () => Promise<string | undefined>;
  /** @internal Hook for interactive mode to capture progressive tool output. */
  _onToolOutput?: (toolName: string, text: string) => void;
}

/**
 * What a command needs of a running instance of its CLI. `"reactor"` and
 * `"agent"`: typed in a second terminal, the command runs in the instance,
 * with its reactor and agent, and the terminal shows its output
 * (`RunOptions.forward`). `"nothing"`: it runs in the process that was
 * started for it.
 */
export type CommandNeeds = "nothing" | "reactor" | "agent";

/** The process a command was sent from (see `CommandContext.caller`). */
export interface CommandCaller {
  /** Its OS user and process id, as it reported them: for the log, not for
   * access decisions. */
  user: string;
  pid: number;
  /** Its working directory. */
  cwd: string;
  /** Whether its stdout is a terminal, and how wide. */
  tty: boolean;
  columns?: number;
  /** Whether it wants colour in the output. */
  color: boolean;
  /**
   * Whom the caller signs the command's actions as, when its request named
   * it. The command's writes are signed by the caller, over the control
   * channel; this is for the log, not for access decisions.
   */
  identity?: CallerIdentity;
}

/** The identity a forwarded command's caller signs as. */
export interface CallerIdentity {
  /** The caller's address. */
  address: string;
  /** The label of the session it signs with ("vetra"). */
  label?: string;
  /** The session key's did:key. */
  key?: string;
}

/**
 * The person's session a Cli's command line signs with: a command forwarded
 * to the running instance has its actions signed here (see
 * `Cli.configureIdentity`).
 */
export interface CallerSession {
  /** What the actions' `context.signer` names. */
  signer: {
    user: { address: string; networkId: string; chainId: number };
    app: { name: string; key: string };
  };
  /** The v2 signature tuple of `action` for `target`. */
  signAction(
    action: import("@powerhousedao/shared/document-model").Action,
    target: import("@powerhousedao/shared/document-model").ActionSigningTarget,
    previousStateHash: string,
  ): Promise<import("@powerhousedao/shared/document-model").Signature>;
  /**
   * A bearer of the session for the instance's requests, naming the host
   * `aud` (a URL or `host[:port]`; false: none, a pre-F3g host's retry), or
   * by default the store's URL (F3g).
   */
  bearer(o: { expiresIn: number; aud?: string | false }): Promise<string>;
}

/** How a Cli's command line signs as the person (`Cli.configureIdentity`). */
export interface IdentityConfiguration {
  /** The session's label: the name its credential signs ("vetra"). */
  label: string;
  /**
   * Opens the session, on the first signature a forwarded command needs: the
   * signing code loads here, not on the start path. `target` is where the
   * instance's writes are checked, so the credential is made known there.
   * `interactive`: a password may be asked on this terminal.
   */
  open(o: {
    workdir: string;
    dataDir: string;
    label: string;
    interactive: boolean;
    target?: { url?: string; dataDir?: string };
  }): Promise<CallerSession>;
}

/**
 * CommandContext without the reactor/agent accessors.
 * Used as TriggerContext.context to avoid duplicate access paths.
 */
export type CoreContext<
  TConfig = Record<string, unknown>,
  R extends DocumentRegistry = AnyRegistry,
> = Omit<CommandContext<TConfig, R>, "reactor" | "agent">;

/**
 * Interactive parameter prompting configuration for a command.
 * Used by the REPL to prompt for missing/optional parameters.
 */
export interface PromptConfig {
  promptForDefaults?: boolean;
  promptOptional?: string[];
}

/**
 * Interactive mode (REPL) configuration.
 * When used in CliOptions, `welcome` may be a Resolvable<string>.
 * After resolution (in `Cli.interactive`), it is always a plain string.
 * TConfig is inferred from the CLI's configSchema.
 */
export interface InteractiveConfig<TConfig = Record<string, unknown>> {
  welcome: Resolvable<string, TConfig>;
  /** Number of trailing lines to show in the output window for tool results. Default: 6. */
  outputWindow?: number;
}

/**
 * Resolved interactive config — all Resolvable values have been resolved.
 */
export interface ResolvedInteractiveConfig {
  welcome: string;
  /** Number of trailing lines to show in the output window for tool results. Default: 6. */
  outputWindow: number;
}

/**
 * A command definition — the atomic unit of ph-clint.
 * Compatible with Mastra createTool() shape.
 */
export interface Command<
  TInput extends z.ZodType = z.ZodType,
  TOutput = unknown,
  TConfig = Record<string, unknown>,
  R extends DocumentRegistry = any,
> {
  id: string;
  description: string;
  inputSchema: TInput;
  outputSchema?: z.ZodType<TOutput>;
  prompt?: PromptConfig;
  /**
   * Field keys from `inputSchema` to be parsed as positional arguments, in order.
   * Positional fields are NOT registered as `--flag` options. A required positional
   * field may not follow an optional one.
   *
   * Example:
   *   inputSchema: z.object({ title: z.string(), priority: z.number().default(1) }),
   *   positional: ['title', 'priority'],
   *   // usage: cli add "Buy milk" 2
   */
  positional?: readonly string[];
  /**
   * What the command needs of a running instance (default `"nothing"`; a
   * skill command needs the agent without saying so). See {@link CommandNeeds}.
   */
  needs?: CommandNeeds;
  /**
   * Whether the command reads what is piped to it (`context.readStdin`), for
   * this input when it is a function. The caller's stdin is then sent along
   * when the command runs in a running instance.
   */
  stdin?: boolean | ((input: Record<string, unknown>) => boolean);
  execute: (
    input: z.output<TInput>,
    context: CommandContext<TConfig, R>,
  ) => Promise<TOutput>;
}

// ── Streaming ────────────────────────────────────────────────────

/**
 * Typed chunks for streaming command/agent output.
 * Framework-agnostic — the Mastra integration maps its fullStream chunks
 * to these types, and the REPL/CLI renders them.
 */
export interface TextDeltaChunk {
  type: "text-delta";
  text: string;
}

export interface ToolCallChunk {
  type: "tool-call";
  toolCallId?: string;
  toolName: string;
  args: unknown;
}

export interface ToolResultChunk {
  type: "tool-result";
  toolCallId?: string;
  toolName: string;
  result: unknown;
  isError: boolean;
}

export interface ToolOutputChunk {
  type: "tool-output";
  toolCallId?: string;
  toolName: string;
  text: string;
}

export interface ErrorChunk {
  type: "error";
  error: string;
  /** Transient failure worth re-attempting (provider 429/5xx, dropped connection). */
  retryable?: boolean;
  statusCode?: number;
  /** Suggested wait before retry, ms (from `retry-after`). */
  retryAfterMs?: number;
}

/**
 * Token usage reported by the model at the end of a step (one LLM turn)
 * or at the end of the full stream. Field names mirror the AI SDK's
 * `LanguageModelUsage` so callers can pass through provider-specific
 * details (cache reads/writes, reasoning tokens) without re-mapping.
 */
export interface StreamUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedInputTokens?: number;
  cacheCreationInputTokens?: number;
  reasoningTokens?: number;
}

export interface StepFinishChunk {
  type: "step-finish";
  usage?: StreamUsage;
  finishReason?: string;
}

export interface FinishChunk {
  type: "finish";
  usage?: StreamUsage;
  finishReason?: string;
}

export type StreamChunk =
  | TextDeltaChunk
  | ToolCallChunk
  | ToolOutputChunk
  | ToolResultChunk
  | ErrorChunk
  | StepFinishChunk
  | FinishChunk;

// ── Agent Provider ───────────────────────────────────────────────

/**
 * A content part in a multimodal prompt. Mirrors the AI SDK's
 * `TextPart | ImagePart` without importing the SDK types directly.
 */
export type AgentContentPart =
  | { type: "text"; text: string }
  | {
      type: "image";
      image: string | Uint8Array | ArrayBuffer | URL;
      mediaType?: string;
    };

/**
 * Input to `AgentProvider.stream()`. Either a plain text string
 * or an array of content parts (text + images).
 */
export type AgentPromptInput = string | AgentContentPart[];

/**
 * Options for streaming an agent prompt.
 */
export interface AgentStreamOptions {
  threadId?: string;
  tools?: Map<string, Command>;
  /** Signal to abort the current stream. When aborted, the underlying LLM request is cancelled. */
  abortSignal?: AbortSignal;
}

/**
 * Abstract agent provider — the boundary between the core and
 * agent integrations (Mastra, etc.). Core code never imports
 * agent framework modules directly.
 */
export interface AgentProvider {
  id: string;
  /** Human-readable display name. */
  name?: string;
  /** Short description of the agent's capabilities. */
  description?: string;
  /** Agent avatar image (data URI or URL). */
  image?: string;
  /** The underlying Mastra Agent instance, if one was used to create this provider. */
  mastraAgent?: unknown;
  stream(
    prompt: AgentPromptInput,
    opts?: AgentStreamOptions,
  ): AsyncGenerator<StreamChunk>;
}

// ── Work Items ────────────────────────────────────────────────────

/**
 * A work item produced by a trigger for the routine loop to execute.
 */
export interface WorkItem {
  type: "command" | "function";
  params: Record<string, unknown>;
  callbacks?: {
    onSuccess?: (result: unknown) => void | Promise<void>;
    onFailure?: (error: Error) => void | Promise<void>;
  };
}

// ── Triggers ──────────────────────────────────────────────────────

/**
 * Context passed to trigger setup() and poll() functions.
 * Provides core infrastructure via `context`, per-trigger state,
 * and lazy accessors for reactor and agent capabilities.
 */
export interface TriggerContext<
  TState = Record<string, unknown>,
  TConfig = Record<string, unknown>,
  R extends DocumentRegistry = AnyRegistry,
> {
  /** Live reference to the core context (workdir, config, emit, services, etc.). */
  context: CoreContext<TConfig, R>;
  /** Full CommandContext assembled from core context + capability accessors. */
  commandContext: CommandContext<TConfig, R>;
  state: TState;
  /** Lazy reactor accessor — returns the ReactorContext or undefined if not configured. */
  reactor: () => Promise<ReactorContext<R> | undefined>;
  /** Lazy agent accessor — returns the AgentProvider or undefined if not configured. */
  agent: () => Promise<AgentProvider | undefined>;
}

/**
 * Options for defineTrigger().
 */
export interface TriggerOptions<
  TState = Record<string, unknown>,
  TConfig = Record<string, unknown>,
  R extends DocumentRegistry = AnyRegistry,
> {
  id: string;
  type: "condition";
  /** Optional initializer called once per trigger instance before setup()/poll(). */
  state?: () => TState;
  setup?: (context: TriggerContext<TState, TConfig, R>) => Promise<void>;
  teardown?: (context: TriggerContext<TState, TConfig, R>) => Promise<void>;
  poll: (
    context: TriggerContext<TState, TConfig, R>,
  ) => Promise<WorkItem | null>;
}

/**
 * A trigger instance — produces work items for the routine loop.
 */
export interface Trigger<
  TState = Record<string, unknown>,
  TConfig = Record<string, unknown>,
  R extends DocumentRegistry = AnyRegistry,
> {
  id: string;
  type: string;
  /** Optional initializer called once per trigger instance before setup()/poll(). */
  state?: () => TState;
  setup?: (context: TriggerContext<TState, TConfig, R>) => Promise<void>;
  teardown?: (context: TriggerContext<TState, TConfig, R>) => Promise<void>;
  poll: (
    context: TriggerContext<TState, TConfig, R>,
  ) => Promise<WorkItem | null>;
}

// ── Routine ───────────────────────────────────────────────────────

/**
 * State machine states for the routine loop.
 */
export type RoutineStatus = "init" | "ready" | "running" | "stopping";

/**
 * A routine — a tick-based execution loop with pluggable triggers.
 */
export interface Routine {
  readonly status: RoutineStatus;
  readonly triggerIds: string[];
  readonly queueLength: number;
  start(): void;
  stop(): Promise<void>;
  /** Optional callback for work item output. Set before start() to capture results. */
  onOutput?: (text: string) => void;
  /** Optional callback for structured stream chunks (tool-call, tool-output, tool-result). */
  onChunk?: (chunk: StreamChunk) => void;
  /** Update the context used for command execution within the routine. */
  setContext(context: CommandContext): void;
  /** Set lazy capability accessors (reactor, agent) and the wrap registry for trigger contexts. */
  setCapabilities<R extends DocumentRegistry = AnyRegistry>(caps: {
    getReactor?: () => Promise<ReactorContext<R> | undefined>;
    getAgent?: () => Promise<AgentProvider | undefined>;
    /** Composed wrap registry from lifecycle hooks. Defaults to IDENTITY_WRAPS when absent. */
    wraps?: WrapRegistry;
  }): void;
}

// ── Process Management ────────────────────────────────────────────

/**
 * A handle to a running or completed process.
 */
export interface ProcessHandle {
  label: string;
  status: "running" | "succeeded" | "failed";
  kill(): void;
}

/**
 * Options for running a bounded shell command.
 */
export interface ProcessRunOptions {
  label?: string;
  timeout?: number;
  cwd?: string;
  env?: Record<string, string>;
  /** Called for each line of output (stdout + stderr combined) as it arrives. */
  onOutput?: (line: string) => void;
}

/**
 * Manages bounded shell command execution.
 */
export interface ProcessManager {
  run(
    command: string,
    opts?: ProcessRunOptions,
  ): Promise<{ success: boolean; output: string }>;
  list(): ProcessHandle[];
}

// ── Services ──────────────────────────────────────────────────────

/**
 * Endpoint type classification for captured service endpoints.
 * Used by integrations (e.g. Mastra) to auto-discover service capabilities.
 */
export type EndpointType =
  | "other"
  | "api-mcp"
  | "api-rest"
  | "api-graphql"
  | "website";

/**
 * A capture definition with a group index and optional endpoint type.
 * When only an index is needed, a plain `number` can be used instead.
 */
export interface CaptureDefinition {
  group: number;
  type?: EndpointType;
}

/**
 * A named readiness pattern for multi-pattern readiness detection.
 * The service becomes ready when ALL patterns have matched.
 *
 * Captures map endpoint names to either a plain group index (`number`)
 * or a `CaptureDefinition` with an optional endpoint type.
 */
export interface ReadinessPattern {
  name: string;
  pattern: RegExp;
  captures?: Record<string, number | CaptureDefinition>;
}

/**
 * Readiness configuration for a service.
 *
 * Supports two forms:
 * - Single pattern: `{ pattern, captures?, timeout, wait? }`
 * - Multiple patterns: `{ patterns, timeout, wait? }` — ready when ALL match
 */
export interface ReadinessConfig {
  /** Single readiness pattern (mutually exclusive with `patterns`). */
  pattern?: RegExp;
  /** Captures for the single pattern. Maps endpoint name → group index or CaptureDefinition. */
  captures?: Record<string, number | CaptureDefinition>;
  /** Multiple named readiness patterns — service is ready when ALL have matched. */
  patterns?: ReadinessPattern[];
  /** Max time (ms) to wait for all patterns to match before marking failed. */
  timeout: number;
  /** Block until ready (default true). When false, mark ready immediately after spawn. */
  wait?: boolean;
}

// ── Project Scanner ──────────────────────────────────────────────

/**
 * Pluggable project detection for a service.
 * When attached to a ServiceDefinition, enables auto-discovery of projects
 * and generation of a `{id}-ls` command.
 */
export interface ProjectScanner {
  isProjectFolder(folderPath: string): boolean;
  getProjectName?(folderPath: string): string;
  getProjectConfig?(folderPath: string): Record<string, unknown>;
  /** Read document linkage from the project's spec/config file. */
  getDocumentLink?(
    folderPath: string,
  ): { documentId: string; documentType: string } | undefined;
}

/**
 * Result of scanning for projects in a directory tree.
 */
export interface ProjectScanResult {
  name: string;
  path: string;
  config?: Record<string, unknown>;
  /** Document ID linked to this project (from getDocumentLink). */
  documentId?: string;
  /** Document type linked to this project. */
  documentType?: string;
}

// ── Preflight checks ─────────────────────────────────────────────

/**
 * Result of a preflight check.
 * Return `{ ok: true }` if the check passes.
 * Return `{ ok: false, message, hint? }` if it fails.
 */
export type PreflightResult =
  | { ok: true }
  | { ok: false; message: string; hint?: string };

/**
 * Context passed to a preflight check before spawning.
 */
export interface PreflightContext<TConfig = Record<string, unknown>> {
  /** Resolved working directory where the process will spawn. */
  cwd: string;
  /** CLI config. */
  config: TConfig;
  /** Start params (from paramsSchema). */
  params?: Record<string, unknown>;
  /** Resolved command string that would be spawned. */
  command: string;
}

/**
 * A preflight check receives the resolved start context and returns pass/fail.
 */
export type PreflightCheck<TConfig = Record<string, unknown>> = (
  ctx: PreflightContext<TConfig>,
) => PreflightResult | Promise<PreflightResult>;

/**
 * Context passed to `ServiceDefinition.command` / `env` builders.
 */
export interface ServiceBuildContext<TConfig = Record<string, unknown>> {
  /** Start params (from paramsSchema). */
  params?: Record<string, unknown>;
  /** Resolved CLI config. */
  config: TConfig;
}

/**
 * Definition for a long-running background service: a shell `command`, or a
 * host run (`run`). Services are child processes of the CLI: they never
 * outlive the process that started them.
 */
export type ServiceDefinition<TConfig = Record<string, unknown>> =
  | CommandServiceDefinition<TConfig>
  | HostServiceDefinition<TConfig>;

/** What both forms of {@link ServiceDefinition} have. */
export interface ServiceDefinitionBase<TConfig = Record<string, unknown>> {
  id: string;
  /** Display name for this service. Defaults to slugToTitle(id) when omitted. */
  name?: string;
  /** Human-readable description of the service. */
  description?: string;
  env?: (ctx: ServiceBuildContext<TConfig>) => Record<string, string>;
  /** Zod schema for typed start parameters (merged into start command flags). */
  paramsSchema?: import("zod").ZodType;
  /** Maximum concurrent instances (default 1). */
  maxInstances?: number;
  /**
   * Checks to run before spawning the process.
   * All checks run in order. First failure aborts the start.
   * Use for fast, cheap validations (file existence, port checks, version checks).
   */
  preflight?: PreflightCheck<TConfig>[];
  readiness?: ReadinessConfig;
  restart?: { enabled: boolean; maxRetries: number; delay: number };
  /** Project scanner for auto-discovery. Enables `{id}-ls` command and panel integration. */
  projectScanner?: ProjectScanner;
}

/** A service that runs a shell command, ready when its output matches `readiness`. */
export interface CommandServiceDefinition<
  TConfig = Record<string, unknown>,
> extends ServiceDefinitionBase<TConfig> {
  command: string | ((ctx: ServiceBuildContext<TConfig>) => string);
  shutdown?: { signal: NodeJS.Signals; timeout: number };
  run?: never;
  endpoints?: never;
}

/**
 * A service that is a host run: `ph run <host> [verb] [-- argv]` in the
 * start's cwd, through host-core's `spawnHost`, with the project as its data
 * dir (its stores and `.ph/run` record are the project's own). The child's
 * output goes to the service log. It is ready once its run record is live,
 * within `readiness.timeout` (patterns and `wait` do not apply), and its
 * endpoints are `endpoints(record)`. A stop ends its stdin, which it takes as
 * a stop request; its process tree is killed only when it has not exited
 * after `shutdown.timeout` (default 30 s).
 */
export interface HostServiceDefinition<
  TConfig = Record<string, unknown>,
> extends ServiceDefinitionBase<TConfig> {
  run: ServiceHostRun;
  /** The endpoints a ready instance reports, read from its run record. A
   * throw fails the start, naming what the record lacks. */
  endpoints?: (
    record: import("@powerhousedao/host-core").RunRecord,
  ) => Record<string, { url: string; type?: EndpointType }>;
  /** No signal: the stop is the end of its stdin. */
  shutdown?: { timeout: number; signal?: never };
  command?: never;
}

/** What {@link HostServiceDefinition} runs. */
export interface ServiceHostRun {
  /** The host: its folder under the project's `hosts/`, or `<package>/<host>`
   * for one an installed package supplies. */
  host: string;
  /** Absent: the host's default verb. A one-shot verb writes no run record
   * and is refused. */
  verb?: string;
  /** The runner's arguments, after `--`. */
  argv?: readonly string[];
  /** Merged into the child's env, under `env(ctx)`. It may not set
   * PH_USER_DATA_DIR: the data dir is the project. */
  env?: Record<string, string>;
}

/**
 * Options for starting a service instance.
 */
export interface ServiceStartOptions {
  /** Working directory for instance identity (affects instance ID via hash). */
  workdir?: string;
  /** Spawn cwd — where the process actually runs. Defaults to process.cwd(). */
  cwd?: string;
  params?: Record<string, unknown>;
  name?: string;
  /** How long a host service lives when the user's supervisor runs it:
   * `caller` (the default) until the process that asked ends, `supervisor`
   * until it is stopped or the supervisor ends. Without a supervisor every
   * instance lives with the process that started it. */
  lifetime?: ServiceLifetime;
}

export type ServiceLifetime = "caller" | "supervisor";

/**
 * Runtime status of a service instance.
 */
export interface ServiceInstanceStatus {
  serviceId: string;
  instanceId: string;
  name: string;
  status: "idle" | "starting" | "ready" | "failed" | "stopping" | "stopped";
  pid?: number;
  endpoints?: Record<string, string>;
  endpointTypes?: Record<string, EndpointType>;
  error?: string;
  restartAttempt?: number;
  workdir?: string;
  params?: Record<string, unknown>;
  /** Set when the user's supervisor holds the instance. */
  supervisor?: SupervisorHold;
}

/** The supervisor that holds a service instance, and what it knows of it. */
export interface SupervisorHold {
  /** The supervisor's process. */
  pid: number;
  /** Its handle for the instance. */
  handle: string;
  lifetime: ServiceLifetime;
  /** It ended on its own and the supervisor starts it again. */
  restarting?: boolean;
  /** The version of the project's ph-cli (or ph-run) that runs it. */
  runnerVersion?: string;
  /** What cannot be done with it, each with the reason. */
  missing?: string[];
  /** Where its restart policy stands: the supervisor applies it. */
  restart?: import("@powerhousedao/host-core/instance").RestartState;
}

/**
 * Runtime status of a service (legacy single-instance view).
 */
export interface ServiceStatus {
  id: string;
  name: string;
  status: "idle" | "starting" | "ready" | "failed" | "stopping" | "stopped";
  pid?: number;
  endpoints?: Record<string, string>;
  error?: string;
  restartAttempt?: number;
}

/**
 * Manager for long-running background services. A manager reports, stops
 * and restarts only the instances it started; one recorded by another
 * process (or left over from an earlier run) is never adopted.
 */
export interface ServiceManager {
  start(id: string, opts?: ServiceStartOptions): Promise<string>;
  stop(id: string, instanceId?: string): Promise<void>;
  /** Stop every instance this manager started (the CLI runtime's teardown
   * calls it). Instances still running when the process ends are killed
   * anyway; this is the graceful path. */
  stopAll(): Promise<void>;
  list(serviceId?: string): ServiceInstanceStatus[];
  /** Get the static definition for a service. */
  getDefinition(id: string): ServiceDefinition | undefined;
  logs(id: string, instanceId?: string, lines?: number): string;
  /** Watch a service's log file for new lines. Returns cleanup function. */
  watchLogs(
    id: string,
    instanceId: string,
    onLine: (line: string) => void,
  ): () => void;
  /** Watch a service for structured stream chunks. Returns cleanup function. */
  watchChunks(
    id: string,
    instanceId: string,
    onChunk: (chunk: StreamChunk) => void,
  ): () => void;
  /** Scan for projects using the service's projectScanner. */
  scanProjects(
    id: string,
    rootDir: string,
  ): import("./project-scanner.js").ProjectScanResult[];
  /** Remove all stopped instance state files (and their log files) for a service. */
  purgeStoppedInstances(id: string): void;
  /** The supervisor of this OS user that host services are started through,
   * when one runs. Rejects when one is recorded and does not answer: nothing
   * may then be started, stopped or listed as if there were none. */
  supervisor?(): Promise<{ pid: number } | undefined>;
}

// ── Event Bus ─────────────────────────────────────────────────────

/**
 * A central event bus for decoupled communication. Typed for framework
 * events via PhClintEvents<R>; arbitrary string events fall through to
 * the `unknown` payload overload.
 */
export interface EventBus<R extends DocumentRegistry = AnyRegistry> {
  emit: EmitFn<R>;
  on: OnFn<R>;
  off: OnFn<R>;
}

// ── Routine Config ────────────────────────────────────────────────

/**
 * Configuration for the routine loop.
 */
export interface RoutineConfig {
  /** Service identity — when set, auto-injects service commands for the routine. */
  id?: string;
  /** Display name for auto-injected service commands. Defaults to slugToTitle(id) when omitted. */
  name?: string;
  tickInterval?: number;
  idleInterval?: number;
  /** Project scanner for auto-discovery. Enables `{id}-ls` command when `id` is set. */
  projectScanner?: ProjectScanner;
}

// ── Resolvable ────────────────────────────────────────────────────

/**
 * A value that can be provided directly or resolved lazily from context.
 * Used for settings that may depend on runtime state (workdir, config).
 * TConfig is inferred from the CLI's configSchema when used inside defineCli().
 */
export type Resolvable<T, TConfig = Record<string, unknown>> =
  | T
  | ((ctx: { workdir: string; config: TConfig }) => T);

// ── Agent Setup Context ───────────────────────────────────────────

/**
 * Context passed to agent factory callbacks.
 * Provides everything the factory needs to construct an agent.
 * TConfig is inferred from the CLI's configSchema.
 */
export interface AgentSetupContext<TConfig = Record<string, unknown>> {
  workdir: string;
  config: TConfig;
  cliName: string;
  cliVersion: string;
  context: CommandContext;
  commands: Command<any, any, any>[];
  /** Skill metadata from PromptsConfig, filtered by agent assignment if configured. */
  skills: import("./skills.js").SkillInfo[];
  /** Full prompts configuration — agent profiles, skill configs, artifact paths. */
  prompts?: PromptsConfig;
  /**
   * The composed wrap registry from registered lifecycle hooks. Always present;
   * identity wraps when no hook contributes. Mastra uses `wraps.tool` and
   * `wraps.agentStream` to instrument tools and the stream generator.
   */
  wraps: WrapRegistry;
}

// ── Agent Loader ──────────────────────────────────────────────────

/**
 * A loader that dynamically imports and constructs the agent.
 * Receives the full AgentSetupContext (including auto-injected commands)
 * and should return a configured AgentProvider.
 */
export type AgentLoader<TConfig = Record<string, unknown>> = (
  ctx: AgentSetupContext<TConfig>,
) => Promise<AgentProvider>;

// ── Lifecycle Hooks & Wrap Registry ───────────────────────────────

/**
 * Bootstrap-phase timestamps captured before plugin onInit runs. Plugins use
 * these to emit retroactive spans covering the pre-config window.
 */
export interface BootTimings {
  /** ms since epoch — set on the first line of bootstrap()/runImpl(). */
  bootStartedAt: number;
  /** ms since epoch — set immediately after resolveConfig() completes. */
  configResolvedAt: number;
  /** ms since epoch — set just before initLifecycle() is invoked. */
  lifecycleInitStartedAt: number;
}

/**
 * Context passed to LifecycleHook.onInit. Fully-resolved config (including
 * plugin schema fragments) plus framework identity and process state.
 */
export interface LifecycleInitContext {
  /** Fully resolved config (the user's schema + every plugin's contributed fields). */
  config: Record<string, unknown>;
  cliName: string;
  cliVersion: string;
  log: Logger;
  eventBus: EventBus<AnyRegistry>;
  /** Path to ~/.ph/<cliname>/ — plugins persist their own state here. */
  userStoreFolder: string;
  /** True when stdin is a TTY — plugins use this to decide whether to prompt. */
  isInteractive: boolean;
  bootTimings: BootTimings;
}

/**
 * The four named wrap points the framework exposes for plugins to instrument.
 * Identity wraps are the default; composition is middleware-style.
 *
 * Important: `agentStream` must return `inner` directly when not wrapping —
 * any passthrough `async function*` adds a generator frame per yield.
 */
export interface WrapRegistry {
  /** Wraps each CLI/agent command execution. */
  command<R>(id: string, inner: () => Promise<R>): Promise<R>;
  /** Wraps the agent stream generator. Return `inner` directly for identity. */
  agentStream<P, O, T>(
    inner: (prompt: P, opts?: O) => AsyncGenerator<T>,
    attrs: { agentId: string },
  ): (prompt: P, opts?: O) => AsyncGenerator<T>;
  /**
   * Wraps each agent tool's execute function. Implementations must forward
   * every invocation argument — Mastra invokes `execute(args, toolContext)`.
   *
   * Any tool fits as it is, a Mastra `Tool` included: `execute` may be
   * absent (Mastra's is optional, so an implementation returns such a tool
   * unwrapped), and it is declared as a method so an `execute` with typed
   * arguments fits as well.
   */
  tool<T extends { execute?(...args: unknown[]): unknown }>(
    name: string,
    tool: T,
  ): T;
  /** Wraps a routine iteration body. */
  routineIteration<R>(
    attrs: { index: number },
    inner: () => Promise<R>,
  ): Promise<R>;
}

/**
 * Returned by LifecycleHook.onInit. Contributes wrap implementations and an
 * optional shutdown function. Empty (no contribute, no shutdown) composes to
 * identity — the plugin had nothing to do this run.
 */
export interface LifecycleHandle {
  contribute?: Partial<WrapRegistry>;
  shutdown?: () => Promise<void>;
}

/**
 * A lifecycle hook is a declarative plugin contract:
 *   - declares an optional config schema fragment (merged at defineCli time)
 *   - declares an `onInit` invoked after config resolves but before any
 *     command/stream/iteration runs (mirrors the AgentLoader timing pattern)
 *
 * Hooks register via `defineCli({ lifecycle: [...] })`. They contribute
 * `WrapRegistry` fragments which the framework composes into a single
 * registry. If `lifecycle` is omitted, the framework uses `IDENTITY_WRAPS`
 * — there is no "telemetry off" branch in core, only "no contributions".
 */
export interface LifecycleHook {
  name: string;
  /** Zod fragment merged into the effective config schema (auto-derives env vars, surfaces in `cli config`). */
  configSchema?: z.ZodObject<any>;
  onInit(ctx: LifecycleInitContext): Promise<LifecycleHandle> | LifecycleHandle;
}

// ── Prompts ──────────────────────────────────────────────────────

/**
 * Agent profile definition for build-time instruction generation.
 */
export interface AgentProfileConfig {
  /** Export name prefix in generated TS (e.g. 'RupertDevAgent' → rupertDevAgentInstructions). */
  name: string;
  /** Template filenames within the profiles directory, concatenated in order. */
  sections: string[];
  /** Skill IDs assigned to this agent. */
  skills: string[];
}

/**
 * Configuration for an individual skill.
 */
export interface SkillConfig {
  description: string;
  /** Zod schema for additional input fields beyond the base `prompt` field. */
  inputSchema?: import("zod").ZodType;
  /** Handlebars instruction template. Receives { skillId, description, prompt, ...extraInputFields }. */
  instructionTemplate?: string;
}

/**
 * Configuration for agent prompts, profiles, and skills.
 */
export interface PromptsConfig {
  /** Candidate directories containing pre-built prompt artifacts (skills, agent profiles). First existing wins. */
  artifacts: string[];
  /** Agent profiles: build-time instruction sections + runtime skill assignments. Key = agent ID. */
  agents?: Record<string, AgentProfileConfig>;
  /** Skill configs: description + optional inputSchema + instructionTemplate. Key = skill folder name.
   *  A plain string is accepted as shorthand for `{ description: string }`. */
  skills?: Record<string, string | SkillConfig>;
}

// ── CLI Metadata ──────────────────────────────────────────────

/**
 * Static, JSON-serializable metadata about a CLI instance.
 * Returned by `Cli.getMetadata()` for use in build-time template contexts.
 */
/** Field metadata for config/command/service parameters in CLI metadata output. */
export interface MetadataField {
  id: string;
  description: string | undefined;
  optional: boolean;
  default?: unknown;
  type: string;
  sensitive: boolean;
}

/** Config field metadata — includes env var name. */
export type ConfigMetadataField = MetadataField & { env: string };

export interface CliMetadata {
  name: string;
  version: string;
  description: string;
  hasInteractive: boolean;
  hasAgent: boolean;
  /** Whether a Powerhouse reactor integration is configured. */
  hasReactor: boolean;
  config: Record<string, ConfigMetadataField> | null;
  commands: Record<
    string,
    {
      id: string;
      description: string;
      params: Record<string, MetadataField>;
    }
  >;
  services: Record<
    string,
    {
      id: string;
      name: string;
      description?: string;
      maxInstances?: number;
      params: Record<string, MetadataField>;
      shutdown?: { signal: string; timeout: number };
      restart?: { enabled: boolean; maxRetries: number; delay: number };
      readinessTimeout?: number;
      /** MCP tool prefix(es) derived from readiness captures with type 'api-mcp'.
       *  undefined = no MCP, string = single MCP endpoint, Record = multiple (keyed by capture name). */
      mcpPrefix?: string | Record<string, string>;
    }
  > | null;
  prompts: {
    artifacts: string[];
    agents: Record<
      string,
      { name: string; sections: string[]; skills: string[] }
    >;
    skills: Record<string, string | SkillConfig>;
    resolved: Record<string, { id: string; description: string }>;
  } | null;
}

// ── CLI ───────────────────────────────────────────────────────────

/**
 * Options for defineCli().
 *
 * Generic over TSchema — inferred from `configSchema`. This propagates the
 * resolved config type into `Resolvable` callbacks, `AgentContext`, and
 * `InteractiveConfig`, so `ctx.config` is fully typed without casts.
 */
export interface CliOptions<
  TSchema extends z.ZodType = z.ZodType<Record<string, unknown>>,
  TSecrets extends z.ZodType = z.ZodType<Record<string, unknown>>,
> {
  name: string;
  version: string;
  description: Resolvable<string, z.infer<TSchema> & z.infer<TSecrets>>;
  commands: Command<any, any, any>[];
  configSchema?: TSchema;
  /** Schema for sensitive config values. Merged into configSchema internally; values are censored in output. */
  secretsSchema?: TSecrets;
  interactive?: InteractiveConfig<z.infer<TSchema> & z.infer<TSecrets>>;
  /**
   * Builds the bearer-token handler for the switchboard's HTTP attachment
   * routes (`/attachments/*`). Called once after config resolves,
   * with the workdir + resolved config; the returned handler mints a token per
   * call (or undefined when none is available). The framework has no identity
   * of its own, so the host CLI supplies this — without it, attachment
   * reservations against an auth-enabled switchboard are unauthenticated and
   * rejected (401).
   */
  attachmentJwtHandler?: (ctx: {
    workdir: string;
    config: z.infer<TSchema> & z.infer<TSecrets>;
  }) => ((url: string) => Promise<string | undefined>) | undefined;
  triggers?: Trigger<any, any, any>[];
  routine?: RoutineConfig;
  /** Service definitions for the ServiceManager. */
  services?: ServiceDefinition<z.infer<TSchema> & z.infer<TSecrets>>[];
  /** Event handlers registered on the event bus. Receives event data and a logger for display output. */
  events?: Record<string, (data: any, log: Logger) => void>;
  /**
   * Implementation-level workdir override. When set, the --workdir/-w CLI flag
   * is hidden — the implementation owns the decision of where the workspace is.
   * When omitted, the user can set it via --workdir or it defaults to cwd.
   */
  workdir?: string;
  /**
   * Implementation-level config defaults. These form layer 5 of the 6-layer
   * config resolution (above hardcoded schema defaults, below user/local config).
   */
  configDefaults?: Record<string, unknown>;
  /**
   * Prompts configuration: agent profiles, skill descriptions, and skill sources.
   * When set, skills are available as CLI commands and auto-installed on first run.
   */
  prompts?: PromptsConfig;
  /**
   * Lifecycle hooks registered with this CLI. Each hook may contribute a
   * config schema fragment (merged into the effective schema, so its fields
   * flow through the 6-layer resolver and `cli config`) and an `onInit`
   * callback invoked after config resolves with the resulting `WrapRegistry`
   * contributions composed into the framework.
   *
   * Identity wraps are the default — omit or pass `[]` for no instrumentation.
   */
  lifecycle?: LifecycleHook[];
}

/**
 * Output handlers for run(). Defaults to process.exit/console.log/process.stderr.
 *
 * For interactive mode testing, `interactiveInput` provides a headless REPL
 * that reads from the iterable instead of rendering Ink.
 */
/** What `RunOptions.onServe` answers when an instance serves already. */
export interface ServeAnswer {
  /** That instance, described for the terminal. */
  running: string;
}

export interface RunOptions {
  exit?: (code: number) => void;
  stdout?: (message: string) => void;
  stderr?: (message: string) => void;
  /** Headless interactive mode: lines are read from this iterable instead of Ink. */
  interactiveInput?: AsyncIterable<string>;
  /** Resume a previous agent conversation by thread ID. */
  resume?: string;
  /** Override workdir for testing (replaces cwd fallback). */
  workdir?: string;
  /** Path to a config file (--config flag value), relative to cwd. */
  configFile?: string;
  /** Override log verbosity. Default: 'info'. */
  logLevel?: LogLevel;
  /**
   * The reactor for this run, in place of the one `configureReactor` set:
   * called lazily, like that configuration's `create`, with the setup
   * context and that configuration (undefined when the CLI set none). A
   * host runner (`@powerhousedao/clint/cli-runner`) attaches a remote
   * switchboard here.
   */
  reactor?: RunReactor;
  /**
   * Called once when the CLI keeps running (interactive, or serving its
   * routine), before it starts anything for that; never for a one-shot
   * command. A host runner writes its run record here. A rejection ends the
   * run: its message on stderr, exit code 1. So does `{ running }`, the
   * description of an instance that serves already: it goes to stdout, and
   * the run ends with exit code 0 having started nothing.
   */
  onServe?: () => void | ServeAnswer | Promise<void | ServeAnswer>;
  /**
   * Stops a run that keeps going as SIGINT or SIGTERM would: the headless
   * keep-alive and the ink shell end, and the CLI tears down. An abort
   * before then takes effect once it is serving. The line-based shell
   * (`-i` on a pipe) and a command in flight do not listen.
   */
  signal?: AbortSignal;
  /**
   * The members of the compound this CLI is the foreground member of, as
   * service instances next to its own services (`context.services`): the
   * panel and the log calls show them; start and stop refuse, since the
   * compound owns their life.
   */
  members?: () => readonly import("@powerhousedao/host-core").MemberStatus[];
  /**
   * The control channel of a running instance of this CLI (from its run
   * record). A command that ends acts on that instance's services through
   * it: `<service>-ps`, `-start`, `-stop` and `-restart` reach what runs
   * there.
   */
  remoteServices?: import("@powerhousedao/host-core/control-channel").ControlRecord;
  /**
   * How this CLI is started so that it keeps running (`ph run <host>`): named
   * when a command that ends is refused a service start.
   */
  serveCommand?: string;
  /**
   * Where the writes of a serving instance are checked, told to callers in
   * `hello`: the switchboard's base URL, and its data folder when callers may
   * write their credentials' records there.
   */
  store?: { url?: string; dataDir?: string };
  /**
   * Where a command that needs the reactor or the agent (`Command.needs`)
   * runs when it is typed as a command that ends: in the running instance of
   * this CLI, which executes it and sends its output and exit code back.
   * Absent, or with `--local` before the command name: in this process, as
   * every other command does.
   */
  forward?: ForwardOptions;
}

/** See `RunOptions.forward`. */
export interface ForwardOptions {
  /**
   * The running instance, from its run record: its control channel, or the
   * protocol of one this process does not speak (the command then fails,
   * naming both). Absent: none runs.
   */
  target?: {
    control?: import("@powerhousedao/host-core/control-channel").ControlRecord;
    protocol?: number;
    pid?: number;
  };
  /**
   * Without a running instance the command fails, saying how to start one
   * (`RunOptions.serveCommand`), and builds no reactor or agent of its own.
   * Default: it runs in this process.
   */
  required?: boolean;
}

/** See `RunOptions.reactor`. */
export type RunReactor = (
  setup: import("../integrations/powerhouse/types.js").ReactorSetupContext,
  configured:
    | import("../integrations/powerhouse/types.js").ReactorConfiguration
    | undefined,
) => Promise<import("../integrations/powerhouse/types.js").ReactorContext>;

/**
 * Environment variable mapping for a config field.
 */
export interface ConfigEnvVar {
  name: string;
  field: string;
  description: string;
}

/**
 * A CLI instance returned by defineCli().
 */
export interface Cli {
  name: string;
  version: string;
  description: string;
  configSchema?: z.ZodType;
  interactive?: InteractiveConfig<any> | ResolvedInteractiveConfig;
  /** True when an agent loader has been set. */
  hasAgent: boolean;
  /** True when a reactor configuration has been set. */
  hasReactor: boolean;
  /** Configure the agent factory — called lazily when the agent is first needed. */
  configureAgent(loader: AgentLoader<any>): void;
  /** Configure the reactor capability — lazy-loaded on first reactor() access. */
  configureReactor<R extends DocumentRegistry = AnyRegistry>(
    config: import("../integrations/powerhouse/types.js").ReactorConfiguration<R>,
  ): void;
  /**
   * How this Cli's command line signs as the person: a command it forwards
   * to the running instance is signed here, over the control channel.
   * Without it, such a command signs as the person's active identity on this
   * computer, a session labelled with the Cli's name in their home folder,
   * when the instance can ask for that; an older instance signs it itself.
   */
  configureIdentity(config: IdentityConfiguration): void;
  getCommand(id: string): Command | undefined;
  listCommands(): Command[];
  execute(
    commandId: string,
    args: Record<string, unknown>,
    context?: CommandContext,
  ): Promise<unknown>;
  parseArgs(commandId: string, argv: string[]): Record<string, unknown>;
  generateHelp(): string;
  generateCommandHelp(commandId: string): string;
  generateCompletion(shell: string): string;
  configEnvVars(): ConfigEnvVar[];
  /** Return static, JSON-serializable metadata about this CLI. */
  getMetadata(): CliMetadata;
  /**
   * Initialize the CLI runtime (workdir, config, context, lazy agent) without
   * entering the command/REPL dispatch loop.  Useful for programmatic access
   * to the configured agent — e.g. in a generated `mastra/index.ts`.
   */
  bootstrap(opts?: BootstrapOptions): Promise<BootstrapResult>;
  run(argv: string[], options?: RunOptions): Promise<void>;
  stopRoutine?(): Promise<void>;
}

// ── Bootstrap ─────────────────────────────────────────────────────

/**
 * Options for `Cli.bootstrap()` — lightweight runtime init without dispatch.
 */
export interface BootstrapOptions {
  /** Explicit workdir (skips resolveWorkdir flag/cwd logic). */
  workdir?: string;
  /** Config file override (equivalent to --config flag). */
  configFile?: string;
  /** Log level — default 'info'. */
  logLevel?: LogLevel;
  /** Custom stdout sink — default console.log. */
  stdout?: (text: string) => void;
  /** Custom stderr sink — default console.error. */
  stderr?: (text: string) => void;
}

/**
 * Result of `Cli.bootstrap()` — provides access to the initialized runtime.
 */
export interface BootstrapResult {
  workdir: string;
  config: Record<string, unknown>;
  context: CommandContext;
  /** Lazy-load the AgentProvider (calls the agent factory on first access). */
  getAgent(): Promise<AgentProvider | undefined>;
  /** The raw Mastra Agent from the provider, if available. Lazy-loads the agent. */
  get mastraAgent(): Promise<unknown>;
}
