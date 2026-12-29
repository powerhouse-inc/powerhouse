/** What Labs reports about a package's published versions. */
import { ph } from "document-model";
import { releasesModel } from "../definition.js";
import {
  InstallerReplaced,
  OtherPackage,
  UnknownVersion,
  VersionChanged,
} from "../errors.js";

export const releasesReports = releasesModel.module("reports", {
  operations: ({ global }) => ({
    recordVersion: global({
      input: ph.input({
        fields: {
          package: ph.String({ required: true }),
          version: ph.String({ required: true }),
          publishedAt: ph.DateTime({ required: true }),
          commit: ph.String(),
        },
      }),
      errors: [OtherPackage, VersionChanged],
      reduce(state, input, { errors }) {
        if (state.package !== null && state.package !== input.package)
          throw new errors.OtherPackage(
            `This document holds ${state.package}, not ${input.package}.`,
          );
        const known = state.versions.find((v) => v.version === input.version);
        if (known !== undefined) {
          if (known.publishedAt !== input.publishedAt)
            throw new errors.VersionChanged(
              `${input.version} was published at ${known.publishedAt}, not ${input.publishedAt}.`,
            );
          const commit = input.commit ?? null;
          if (commit === null || commit === known.commit) return;
          if (known.commit !== null)
            throw new errors.VersionChanged(
              `${input.version} was built from ${known.commit}, not ${commit}.`,
            );
          known.commit = commit;
          return;
        }
        state.package = input.package;
        const next = {
          version: input.version,
          publishedAt: input.publishedAt,
          commit: input.commit ?? null,
          removedAt: null,
          images: [],
          installers: [],
        };
        const at = state.versions.findIndex(
          (v) => v.publishedAt < input.publishedAt,
        );
        if (at === -1) state.versions.push(next);
        else state.versions.splice(at, 0, next);
      },
    }),

    addImage: global({
      input: ph.input({
        fields: {
          version: ph.String({ required: true }),
          repository: ph.String({ required: true }),
          tag: ph.String({ required: true }),
          digest: ph.String({ required: true }),
          sizeBytes: ph.Int(),
          pushedAt: ph.DateTime({ required: true }),
        },
      }),
      errors: [UnknownVersion],
      reduce(state, input, { errors }) {
        const version = state.versions.find((v) => v.version === input.version);
        if (version === undefined)
          throw new errors.UnknownVersion(`${input.version} is not recorded.`);
        const known = version.images.some(
          (i) =>
            i.repository === input.repository &&
            i.tag === input.tag &&
            i.digest === input.digest,
        );
        if (known) return;
        version.images.push({
          repository: input.repository,
          tag: input.tag,
          digest: input.digest,
          sizeBytes: input.sizeBytes ?? null,
          pushedAt: input.pushedAt,
        });
      },
    }),

    addInstaller: global({
      input: ph.input({
        fields: {
          version: ph.String({ required: true }),
          name: ph.String({ required: true }),
          os: ph.String({ required: true }),
          arch: ph.String({ required: true }),
          kind: ph.String({ required: true }),
          sizeBytes: ph.Int({ required: true }),
          sha256: ph.String({ required: true }),
          uploadedAt: ph.DateTime({ required: true }),
          updater: ph.Boolean({ required: true }),
        },
      }),
      errors: [UnknownVersion, InstallerReplaced],
      reduce(state, input, { errors }) {
        const version = state.versions.find((v) => v.version === input.version);
        if (version === undefined)
          throw new errors.UnknownVersion(`${input.version} is not recorded.`);
        const known = version.installers.find((i) => i.name === input.name);
        if (known !== undefined) {
          if (known.sha256 !== input.sha256)
            throw new errors.InstallerReplaced(
              `${input.name} of ${input.version} is already uploaded with another sha256.`,
            );
          return;
        }
        version.installers.push({
          name: input.name,
          os: input.os,
          arch: input.arch,
          kind: input.kind,
          sizeBytes: input.sizeBytes,
          sha256: input.sha256,
          uploadedAt: input.uploadedAt,
          updater: input.updater,
        });
      },
    }),

    markVersionRemoved: global({
      input: ph.input({
        fields: {
          version: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: [UnknownVersion],
      reduce(state, input, { errors }) {
        const version = state.versions.find((v) => v.version === input.version);
        if (version === undefined)
          throw new errors.UnknownVersion(`${input.version} is not recorded.`);
        if (version.removedAt === null) version.removedAt = input.at;
      },
    }),
  }),
});
