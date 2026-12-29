import type { ActionOf, DocumentOf } from "document-model";
import { VetraPackageV2 } from "../../document-models/vetra-package/index.js";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import {
  renameDriveNode,
  useSelectedDriveId,
  useSetPHDocumentEditorConfig,
} from "@powerhousedao/reactor-browser";
import type { EditorProps as PHEditorProps } from "@powerhousedao/shared/document-model";
import { useCallback, useRef } from "react";
import { MetaForm } from "./components/MetaForm.js";
import { editorConfig } from "./config.js";

const {
  addPackageKeyword,
  removePackageKeyword,
  setPackageAuthorName,
  setPackageAuthorWebsite,
  setPackageCategory,
  setPackageDescription,
  setPackageGithubUrl,
  setPackageName,
  setPackageNpmUrl,
} = VetraPackageV2.actions;

export type EditorProps = PHEditorProps<
  DocumentOf<typeof VetraPackageV2>,
  ActionOf<typeof VetraPackageV2>
> & {
  displayToolbar?: boolean;
};

export default function Editor(props: EditorProps) {
  const { document, dispatch, displayToolbar = true } = props;
  useSetPHDocumentEditorConfig(editorConfig);
  const driveId = useSelectedDriveId();
  const documentId = document.header.id;

  const onNameChange = useCallback(
    (name: string) => {
      if (!document.state.global.name && !name) return;
      if (name === document.state.global.name) return;

      dispatch(setPackageName({ name }));
    },
    [document.state.global.name, dispatch],
  );

  // The document is named after the package too, so the drive's row shows it:
  // once per edit, when the Name field is left, one rename at a time, and only
  // the latest name (renameDriveNode writes the document and the drive).
  const renaming = useRef<Promise<void>>(Promise.resolve());
  const wantedName = useRef<string | null>(null);
  const documentName = document.header.name;
  const onNameLeave = useCallback(
    (typed: string) => {
      const name = typed.trim();
      if (!driveId || !name || name === documentName) return;
      wantedName.current = name;
      renaming.current = renaming.current.then(async () => {
        if (wantedName.current !== name) return;
        try {
          await renameDriveNode(driveId, documentId, name);
        } catch (error) {
          console.warn(
            `[vetra-package] the document keeps its name: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      });
    },
    [driveId, documentId, documentName],
  );

  const onDescriptionChange = useCallback(
    (description: string) => {
      if (!document.state.global.description && !description) return;
      if (description === document.state.global.description) return;

      dispatch(setPackageDescription({ description }));
    },
    [document.state.global.description, dispatch],
  );

  const onCategoryChange = useCallback(
    (category: string) => {
      if (!document.state.global.category && !category) return;
      if (category === document.state.global.category) return;

      dispatch(setPackageCategory({ category }));
    },
    [document.state.global.category, dispatch],
  );

  const onPublisherChange = useCallback(
    (name: string) => {
      if (!document.state.global.author.name && !name) return;
      if (name === document.state.global.author.name) return;

      dispatch(setPackageAuthorName({ name }));
    },
    [document.state.global.author.name, dispatch],
  );

  const onPublisherUrlChange = useCallback(
    (website: string) => {
      if (!document.state.global.author.website && !website) return;
      if (website === document.state.global.author.website) return;

      dispatch(setPackageAuthorWebsite({ website }));
    },
    [document.state.global.author.website, dispatch],
  );

  const onGithubRepositoryChange = useCallback(
    (url: string) => {
      if (!document.state.global.githubUrl && !url) return;
      if (url === document.state.global.githubUrl) return;

      dispatch(setPackageGithubUrl({ url }));
    },
    [document.state.global.githubUrl, dispatch],
  );

  const onNpmPackageChange = useCallback(
    (url: string) => {
      if (!document.state.global.npmUrl && !url) return;
      if (url === document.state.global.npmUrl) return;

      dispatch(setPackageNpmUrl({ url }));
    },
    [document.state.global.npmUrl, dispatch],
  );

  const onAddKeyword = useCallback(
    (keyword: { id: string; label: string }) => {
      dispatch(addPackageKeyword(keyword));
    },
    [dispatch],
  );

  const onRemoveKeyword = useCallback(
    (id: string) => {
      dispatch(removePackageKeyword({ id }));
    },
    [dispatch],
  );

  return (
    <div className="bg-background p-6">
      {displayToolbar && <DocumentToolbar document={document} />}
      <MetaForm
        name={document.state.global.name ?? ""}
        description={document.state.global.description ?? ""}
        category={document.state.global.category ?? ""}
        publisher={document.state.global.author.name ?? ""}
        publisherUrl={document.state.global.author.website ?? ""}
        githubRepository={document.state.global.githubUrl ?? ""}
        npmPackage={document.state.global.npmUrl ?? ""}
        appDid={document.state.global.appDid}
        keywords={document.state.global.keywords}
        onNameChange={onNameChange}
        onNameLeave={onNameLeave}
        onDescriptionChange={onDescriptionChange}
        onCategoryChange={onCategoryChange}
        onPublisherChange={onPublisherChange}
        onPublisherUrlChange={onPublisherUrlChange}
        onGithubRepositoryChange={onGithubRepositoryChange}
        onNpmPackageChange={onNpmPackageChange}
        onAddKeyword={onAddKeyword}
        onRemoveKeyword={onRemoveKeyword}
      />
    </div>
  );
}
