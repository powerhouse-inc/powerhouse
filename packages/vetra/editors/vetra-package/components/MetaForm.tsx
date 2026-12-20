import type { SourceOf } from "document-model";
import type * as declared from "../../../document-models/vetra-package/v2/definition.js";
import { useState } from "react";
import {
  isWebUrl,
  useDraftField,
  type DraftField,
} from "../hooks/useDraftField.js";
import {
  PackageGithubSlotOutlet,
  usePackageGithubSlot,
} from "../github-slot.js";

type Keyword = SourceOf<typeof declared.Keyword>;

export interface MetaFormProps {
  name: string;
  description: string;
  category: string;
  publisher: string;
  publisherUrl: string;
  githubRepository: string;
  npmPackage: string;
  /** The app's founding DID (read-only); null or absent until set. */
  appDid?: string | null;
  keywords: Keyword[];
  onNameChange?: (name: string) => void;
  /** The Name field was left after the person changed it (its text, untrimmed). */
  onNameLeave?: (name: string) => void;
  onDescriptionChange?: (description: string) => void;
  onCategoryChange?: (category: string) => void;
  onPublisherChange?: (publisher: string) => void;
  onPublisherUrlChange?: (publisherUrl: string) => void;
  onGithubRepositoryChange?: (githubRepository: string) => void;
  onNpmPackageChange?: (npmPackage: string) => void;
  onAddKeyword?: (keyword: { id: string; label: string }) => void;
  onRemoveKeyword?: (id: string) => void;
}

export const MetaForm: React.FC<MetaFormProps> = (props) => {
  const {
    name: initialName,
    description: initialDescription,
    category: initialCategory,
    publisher: initialPublisher,
    publisherUrl: initialPublisherUrl,
    githubRepository: initialGithubRepository,
    npmPackage: initialNpmPackage,
    appDid,
    keywords: initialKeywords,
    onNameChange,
    onNameLeave,
    onDescriptionChange,
    onCategoryChange,
    onPublisherChange,
    onPublisherUrlChange,
    onGithubRepositoryChange,
    onNpmPackageChange,
    onAddKeyword,
    onRemoveKeyword,
  } = props;

  // A host that connects projects to GitHub shows its own GitHub section.
  const hasGithubSlot = usePackageGithubSlot() !== undefined;

  // Every text field follows the document: it shows the document's value
  // unless the person is typing, and writes only what the person typed.
  const name = useDraftField(initialName, (next) => onNameChange?.(next));
  const description = useDraftField(initialDescription, (next) =>
    onDescriptionChange?.(next),
  );
  const publisher = useDraftField(initialPublisher, (next) =>
    onPublisherChange?.(next),
  );
  // Web addresses are written without the spaces a paste often brings.
  const urlField = { validate: (text: string) => isWebUrl(text.trim()) };
  const publisherUrl = useDraftField(
    initialPublisherUrl,
    (next) => onPublisherUrlChange?.(next.trim()),
    urlField,
  );
  const githubRepository = useDraftField(
    initialGithubRepository,
    (next) => onGithubRepositoryChange?.(next.trim()),
    urlField,
  );
  const npmPackage = useDraftField(
    initialNpmPackage,
    (next) => onNpmPackageChange?.(next.trim()),
    urlField,
  );

  // The chosen category shows at once; the document's takes over once it lands.
  const [categoryChoice, setCategoryChoice] = useState<string | null>(null);
  const [categoryFrom, setCategoryFrom] = useState(initialCategory);
  if (categoryFrom !== initialCategory) {
    setCategoryFrom(initialCategory);
    setCategoryChoice(null);
  }

  // Keywords change by explicit add/remove; the list follows the document too.
  const [keywords, setKeywords] = useState<Keyword[]>(initialKeywords);
  const [keywordsFrom, setKeywordsFrom] = useState(initialKeywords);
  if (keywordsFrom !== initialKeywords) {
    setKeywordsFrom(initialKeywords);
    setKeywords(initialKeywords);
  }
  const [keywordInput, setKeywordInput] = useState("");

  return (
    <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-3">
      {/* Left Column */}
      <div className="space-y-6">
        {/* Name Field */}
        <div>
          <label
            htmlFor="package-name"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            Name
          </label>
          <input
            id="package-name"
            type="text"
            value={name.text}
            onChange={(e) => name.onChange(e.target.value)}
            onBlur={() => {
              if (name.dirty) onNameLeave?.(name.text);
              name.onBlur();
            }}
            className="w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect"
          />
        </div>

        {/* Description Field */}
        <div>
          <label
            htmlFor="package-description"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            Description
          </label>
          <textarea
            id="package-description"
            rows={6}
            value={description.text}
            onChange={(e) => description.onChange(e.target.value)}
            onBlur={description.onBlur}
            className="w-full resize-none rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect"
          />
        </div>
      </div>

      {/* Middle Column */}
      <div className="space-y-6">
        {/* Category Field */}
        <div>
          <label
            htmlFor="package-category"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            Category
          </label>
          <select
            id="package-category"
            value={categoryChoice ?? initialCategory}
            onChange={(e) => {
              setCategoryChoice(e.target.value);
              onCategoryChange?.(e.target.value);
            }}
            className="w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect"
          >
            <option value="">Not selected</option>
            <option value="Productivity">Productivity</option>
            <option value="Governance">Governance</option>
            <option value="Project Management">Project Management</option>
            <option value="Finance">Finance</option>
            <option value="Legal">Legal</option>
            <option value="People & Culture">People & Culture</option>
            <option value="Engineering">Engineering</option>
          </select>
        </div>

        {/* Publisher Field */}
        <div>
          <label
            htmlFor="package-publisher"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            Publisher
          </label>
          <input
            id="package-publisher"
            type="text"
            value={publisher.text}
            onChange={(e) => publisher.onChange(e.target.value)}
            onBlur={publisher.onBlur}
            className="w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect"
          />
        </div>

        {/* Publisher URL Field */}
        <div>
          <label
            htmlFor="package-publisher-url"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            Publisher URL
          </label>
          <input
            id="package-publisher-url"
            type="text"
            value={publisherUrl.text}
            onChange={(e) => publisherUrl.onChange(e.target.value)}
            onBlur={publisherUrl.onBlur}
            aria-invalid={publisherUrl.invalid}
            className="w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect"
          />
          <InvalidUrl field={publisherUrl} />
        </div>

        {/* Keywords Field */}
        <div>
          <label
            htmlFor="package-keywords"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            Keywords
          </label>
          <div className="space-y-2">
            <input
              id="package-keywords"
              type="text"
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && keywordInput.trim()) {
                  e.preventDefault();
                  const newKeyword = {
                    id: Date.now().toString(), // Generate a unique ID
                    label: keywordInput.trim(),
                  };
                  setKeywords([...keywords, newKeyword]);
                  onAddKeyword?.(newKeyword);
                  setKeywordInput("");
                }
              }}
              placeholder="Type a keyword and press Enter"
              className="w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect"
            />
            <div className="flex min-h-[80px] flex-wrap gap-2 rounded-md border border-border p-3">
              {keywords.map((keyword) => (
                <span
                  key={keyword.id}
                  className="inline-flex items-center rounded-sm border border-info bg-info/10 px-2 py-0.5 text-xs text-info"
                >
                  {keyword.label}
                  <button
                    onClick={() => {
                      setKeywords(keywords.filter((k) => k.id !== keyword.id));
                      onRemoveKeyword?.(keyword.id);
                    }}
                    className="ml-1 text-info hover:hover-effect focus:outline-none"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Column */}
      <div className="space-y-6">
        {/* Github Repository Field: the host's GitHub connection when it provides one */}
        <div>
          {hasGithubSlot ? (
            <>
              <p className="mb-2 block text-sm font-medium text-foreground">
                Github Repository
              </p>
              <PackageGithubSlotOutlet
                githubUrl={initialGithubRepository || null}
              />
            </>
          ) : (
            <>
              <label
                htmlFor="package-github"
                className="mb-2 block text-sm font-medium text-foreground"
              >
                Github Repository
              </label>
              <input
                id="package-github"
                type="text"
                value={githubRepository.text}
                onChange={(e) => githubRepository.onChange(e.target.value)}
                onBlur={githubRepository.onBlur}
                aria-invalid={githubRepository.invalid}
                className="w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect"
              />
              <InvalidUrl field={githubRepository} />
            </>
          )}
        </div>

        {/* NPM-package Field */}
        <div>
          <label
            htmlFor="package-npm"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            NPM-package
          </label>
          <input
            id="package-npm"
            type="text"
            value={npmPackage.text}
            onChange={(e) => npmPackage.onChange(e.target.value)}
            onBlur={npmPackage.onBlur}
            aria-invalid={npmPackage.invalid}
            className="w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect"
          />
          <InvalidUrl field={npmPackage} />
        </div>

        {/* App DID: the founding key `ph init` minted; read-only, set once */}
        <div>
          <label
            htmlFor="package-app-did"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            App DID
          </label>
          <input
            id="package-app-did"
            type="text"
            value={appDid ?? ""}
            placeholder="Not set"
            readOnly
            className="w-full cursor-default rounded-md border border-border bg-background px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground"
          />
        </div>

        {/* Version Field */}
        <div>
          <label
            htmlFor="package-version"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            Version
          </label>
          <input
            id="package-version"
            type="text"
            placeholder="1.0.0-dev"
            disabled
            className="w-full cursor-not-allowed rounded-md border border-border bg-background px-3 py-2 text-foreground placeholder:text-muted-foreground disabled:disabled-effect"
          />
        </div>

        {/* License Field */}
        <div>
          <label
            htmlFor="package-license"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            License
          </label>
          <input
            id="package-license"
            type="text"
            placeholder="AGPL-3.0-only"
            disabled
            className="w-full cursor-not-allowed rounded-md border border-border bg-background px-3 py-2 text-foreground placeholder:text-muted-foreground disabled:disabled-effect"
          />
        </div>

        {/* Install with Field */}
        <div>
          <label
            htmlFor="package-install"
            className="mb-2 block text-sm font-medium text-foreground"
          >
            Install with:
          </label>
          <input
            id="package-install"
            type="text"
            placeholder="@powerhousedao/todo-demo-package"
            disabled
            className="w-full cursor-not-allowed rounded-md border border-border bg-background px-3 py-2 text-foreground placeholder:text-muted-foreground disabled:disabled-effect"
          />
        </div>
      </div>
    </div>
  );
};

/** Said under a web-address field whose text is not one; nothing is written meanwhile. */
function InvalidUrl({ field }: { field: DraftField }) {
  return field.invalid ? (
    <p role="alert" className="mt-1 text-xs text-destructive">
      Not a valid URL
    </p>
  ) : null;
}
