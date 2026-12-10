import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import {
  renameDriveNode,
  useSelectedDriveId,
  useSetPHDocumentEditorConfig,
} from "@powerhousedao/reactor-browser";
import type { EditorProps as PHEditorProps } from "@powerhousedao/shared/document-model";
import { useCallback } from "react";
import {
  addPackageKeyword,
  removePackageKeyword,
  setPackageAuthorName,
  setPackageAuthorWebsite,
  setPackageCategory,
  setPackageDescription,
  setPackageGithubUrl,
  setPackageName,
  setPackageNpmUrl,
} from "../../document-models/vetra-package/index.js";
import type {
  VetraPackageAction,
  VetraPackageDocument,
} from "../../document-models/vetra-package/index.js";
import { MetaForm } from "./components/MetaForm.js";
import { editorConfig } from "./config.js";

export type EditorProps = PHEditorProps<
  VetraPackageDocument,
  VetraPackageAction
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
      // The document is named after the package too, so the drive's row shows it.
      if (driveId && documentId && name.trim()) {
        renameDriveNode(driveId, documentId, name).catch((error: unknown) => {
          console.warn(
            `[vetra-package] the document keeps its name: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      }
    },
    [document.state.global.name, dispatch, driveId, documentId],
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
        keywords={document.state.global.keywords}
        onNameChange={onNameChange}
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
