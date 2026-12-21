import type { InputOf, SourceOf } from "document-model";
import type * as declared from "../../../document-models/document-editor/v1/definition.js";
import { Suspense, useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";
import { StatusPill } from "../../components/index.js";
import { useAvailableDocumentTypes, useDebounce } from "../../hooks/index.js";

type AddDocumentTypeInput = InputOf<typeof declared.AddDocumentTypeInput>;
type DocumentTypeItem = SourceOf<typeof declared.DocumentTypeItem>;
type RemoveDocumentTypeInput = InputOf<typeof declared.RemoveDocumentTypeInput>;

export interface DocumentEditorFormProps {
  editorName?: string;
  documentTypes?: DocumentTypeItem[];
  status?: string;
  onEditorNameChange?: (name: string) => void;
  onAddDocumentType?: (input: AddDocumentTypeInput) => void;
  onRemoveDocumentType?: (input: RemoveDocumentTypeInput) => void;
  onConfirm?: () => void;
}

function DocumentTypeSelectUI(
  props: React.SelectHTMLAttributes<HTMLSelectElement>,
) {
  return (
    <select
      id="supported-document-types"
      className="w-full rounded-md border border-border px-3 py-2 text-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none"
      {...props}
    >
      <option value="">Select a document type</option>
      {props.children}
    </select>
  );
}

function DocumentTypeSelect({
  documentTypes,
  setDocumentTypes,
  onAddDocumentType,
  onRemoveDocumentType,
}: {
  setDocumentTypes: (documentTypes: DocumentTypeItem[]) => void;
} & Pick<
  DocumentEditorFormProps,
  "documentTypes" | "onAddDocumentType" | "onRemoveDocumentType"
>) {
  // Get available document types from the hook (vetra drive only for document editor)
  const availableDocumentTypes = useAvailableDocumentTypes(true);
  const [selectedDocumentType, setSelectedDocumentType] = useState("");

  return (
    <DocumentTypeSelectUI
      value={selectedDocumentType}
      onChange={(e) => {
        const selectedValue = e.target.value;
        if (selectedValue) {
          // Remove existing document type if any

          const existingType = documentTypes?.at(0);
          if (existingType) {
            onRemoveDocumentType?.({ id: existingType.id });
          }

          // Add the new document type
          const newTypeInput: AddDocumentTypeInput = {
            id: Date.now().toString(), // Generate a unique ID
            documentType: selectedValue,
          };
          const newType: DocumentTypeItem = {
            id: newTypeInput.id,
            documentType: newTypeInput.documentType,
          };
          setDocumentTypes([newType]); // Replace with single item array
          onAddDocumentType?.(newTypeInput);
        }
        setSelectedDocumentType("");
      }}
    >
      {availableDocumentTypes.map((docType) => (
        <option key={docType} value={docType}>
          {docType}
        </option>
      ))}
    </DocumentTypeSelectUI>
  );
}

export const DocumentEditorForm: React.FC<DocumentEditorFormProps> = ({
  editorName: initialEditorName = "",
  documentTypes: initialDocumentTypes = [],
  status = "DRAFT",
  onEditorNameChange,
  onAddDocumentType,
  onRemoveDocumentType,
  onConfirm,
}) => {
  const [editorName, setEditorName] = useState(initialEditorName);
  const [documentTypes, setDocumentTypes] =
    useState<DocumentTypeItem[]>(initialDocumentTypes);
  const [isConfirmed, setIsConfirmed] = useState(false);

  // Use the debounce hook for name changes
  useDebounce(editorName, onEditorNameChange, 300);

  // Update local state when initial values change
  useEffect(() => {
    // eslint-disable-next-line react-hooks-extra/set-state-in-effect
    setEditorName(initialEditorName);
  }, [initialEditorName]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks-extra/set-state-in-effect
    setDocumentTypes(initialDocumentTypes);
  }, [initialDocumentTypes]);

  // Reset confirmation state if status changes back to DRAFT
  useEffect(() => {
    if (status === "DRAFT") {
      // eslint-disable-next-line react-hooks-extra/set-state-in-effect
      setIsConfirmed(false);
    }
  }, [status]);

  // Check if form should be read-only
  const isReadOnly = isConfirmed || status === "CONFIRMED";

  const handleConfirm = () => {
    if (editorName.trim() && documentTypes.length > 0) {
      setIsConfirmed(true); // Immediate UI update
      onConfirm?.();
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium text-foreground">
          Editor Configuration
        </h2>
        <StatusPill
          status={status === "CONFIRMED" ? "confirmed" : "draft"}
          label={status === "CONFIRMED" ? "Confirmed" : "Draft"}
        />
      </div>

      {/* Editor Name Field */}
      <div>
        <label
          htmlFor="editor-name"
          className="mb-2 block text-sm font-medium text-foreground"
        >
          Editor Name
        </label>
        <input
          id="editor-name"
          type="text"
          value={editorName}
          onChange={(e) => setEditorName(e.target.value)}
          disabled={isReadOnly}
          className={twMerge(
            "w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect",
            isReadOnly ? "cursor-not-allowed bg-muted" : "",
          )}
        />
      </div>

      {/* Supported Document Types Field */}
      <div>
        <label
          htmlFor="supported-document-types"
          className="mb-2 block text-sm font-medium text-foreground"
        >
          Supported Document Types
        </label>
        <div className="space-y-2">
          {!isReadOnly && (
            <Suspense fallback={<DocumentTypeSelectUI />}>
              <DocumentTypeSelect
                documentTypes={documentTypes}
                setDocumentTypes={setDocumentTypes}
                onAddDocumentType={onAddDocumentType}
                onRemoveDocumentType={onRemoveDocumentType}
              />
            </Suspense>
          )}
          <div className="space-y-1">
            {documentTypes.map((type) => (
              <div key={type.id} className="flex items-center py-1">
                <span className="text-sm text-foreground">
                  {type.documentType}
                </span>
                {!isReadOnly && (
                  <button
                    onClick={() => {
                      setDocumentTypes([]);
                      onRemoveDocumentType?.({ id: type.id });
                    }}
                    className="ml-2 text-muted-foreground hover:hover-effect focus:outline-none"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Confirm Button - only show if not in read-only mode */}
      {!isReadOnly && (
        <div>
          <button
            onClick={handleConfirm}
            disabled={!editorName.trim() || documentTypes.length === 0}
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground hover:hover-effect focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-none disabled:disabled-effect"
          >
            Confirm
          </button>
        </div>
      )}
    </div>
  );
};
