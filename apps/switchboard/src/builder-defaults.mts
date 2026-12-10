import type {
  ReactorBuilder,
  ReactorFeatureFlags,
} from "@powerhousedao/reactor";
import {
  ChannelScheme,
  type IDocumentModelLoader,
  type JwtHandler,
  type ReactorClientBuilder,
  type SignerConfig,
  type SyncRefusalHandler,
} from "@powerhousedao/reactor";
import {
  baseDocumentModels,
  getUniqueDocumentModels,
} from "@powerhousedao/reactor-api";
import type {
  DocumentModelModule,
  SignaturePolicy,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import type { ILogger } from "document-model";

export type SwitchboardReactorDefaultsOptions = {
  // Extra models registered alongside the baseline (document-model, drive,
  // reactor-drive, reactor-group). Deduped by id.
  documentModels?: DocumentModelModule[];
  /** Upgrade manifests for versioned models, one per document type. */
  upgradeManifests?: UpgradeManifest<readonly number[]>[];
  /** Default true. */
  includeBaseModels?: boolean;
  /**
   * Channel scheme. Defaults to `ChannelScheme.SWITCHBOARD`, which populates
   * `reactorModule.syncModule.syncManager` — required by reactor-api. Set
   * to `false` if the caller configures sync itself (`withChannelScheme` or
   * `withSync`); the builder refuses both together.
   */
  channelScheme?: ChannelScheme | false;
  /**
   * How the client channels a SWITCHBOARD reactor opens to other reactors
   * (its `remoteDrives`) authenticate: `jwtHandler` mints each request's
   * bearer, `onRefused` hears a 401 or 403. Omit both to sync anonymously.
   */
  clientSync?: { jwtHandler?: JwtHandler; onRefused?: SyncRefusalHandler };
  /** Defaults to true. Set false when the caller owns SIGINT handling. */
  signalHandlers?: boolean;
  /** Executor tuning. Omit to use the reactor's own defaults. */
  executorConfig?: {
    maxSkipThreshold?: number;
    featureFlags?: Partial<ReactorFeatureFlags>;
  };
  /** Wire dynamic document-model loading via HTTP. */
  documentModelLoader?: IDocumentModelLoader;
  logger?: ILogger;
  /**
   * Identity signer (typically from `getRenownSignerConfig`). Signs client
   * writes and the operations the executor synthesizes, in pooled workers
   * through `workerSigner`; omit for unsigned operation.
   */
  signer?: SignerConfig;
  /**
   * Which keys may sign as which users (typically from
   * `getRenownTrustPolicyConfig`); wins over one carried by `signer`.
   */
  trustPolicy?: Pick<SignerConfig, "trustPolicy" | "workerTrustPolicy">;
  /** What the client creates new documents as; see `resolveCreateSignaturePolicy`. */
  createSignaturePolicy?: SignaturePolicy;
};

/**
 * Apply switchboard's standard configuration to a reactor + client builder
 * pair. Each piece is opt-out via the options object; defaults mirror what
 * `startSwitchboard` does when building a reactor itself. Mutates both
 * builders in place.
 *
 * Does NOT touch kysely or read models — callers wire those themselves
 * (see `withKysely` / `withReadModelFactory` on the reactor builder).
 */
/** The models switchboard always registers alongside package models. */
export function switchboardBaseDocumentModels() {
  return baseDocumentModels.map(([, model]) => model);
}

export function applySwitchboardReactorDefaults(
  reactorBuilder: ReactorBuilder,
  clientBuilder: ReactorClientBuilder,
  options: SwitchboardReactorDefaultsOptions = {},
): void {
  const baseModels =
    options.includeBaseModels !== false ? switchboardBaseDocumentModels() : [];
  const extra = options.documentModels ?? [];
  if (baseModels.length || extra.length) {
    reactorBuilder.withDocumentModelSources(
      getUniqueDocumentModels(baseModels, extra),
    );
  }

  if (options.upgradeManifests?.length) {
    reactorBuilder.withUpgradeManifests(options.upgradeManifests);
  }

  const scheme =
    options.channelScheme === undefined
      ? ChannelScheme.SWITCHBOARD
      : options.channelScheme;
  if (scheme !== false) {
    reactorBuilder.withChannelScheme(scheme);
  }
  if (scheme === ChannelScheme.SWITCHBOARD) {
    reactorBuilder.withClientChannel(options.clientSync ?? {});
  }

  if (options.signalHandlers !== false) {
    reactorBuilder.withSignalHandlers();
  }

  if (
    options.executorConfig?.maxSkipThreshold !== undefined ||
    options.executorConfig?.featureFlags !== undefined
  ) {
    reactorBuilder.withExecutorConfig({
      ...(options.executorConfig.maxSkipThreshold !== undefined
        ? { maxSkipThreshold: options.executorConfig.maxSkipThreshold }
        : {}),
      ...(options.executorConfig.featureFlags !== undefined
        ? { featureFlags: options.executorConfig.featureFlags }
        : {}),
    });
  }

  if (options.documentModelLoader) {
    reactorBuilder.withDocumentModelLoader(options.documentModelLoader);
  }

  if (options.logger) {
    reactorBuilder.withLogger(options.logger);
  }

  if (options.signer) {
    clientBuilder.withSigner(options.signer);
    reactorBuilder.withSigner(
      options.signer.signer,
      options.signer.workerSigner,
    );
  }

  if (options.createSignaturePolicy) {
    clientBuilder.withCreateSignaturePolicy(options.createSignaturePolicy);
  }

  const trust = options.trustPolicy ?? options.signer;
  if (trust?.trustPolicy) {
    reactorBuilder.withTrustPolicy(trust.trustPolicy, trust.workerTrustPolicy);
  }
}
