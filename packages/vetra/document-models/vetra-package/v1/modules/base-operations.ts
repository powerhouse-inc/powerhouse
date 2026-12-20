import {
  AddPackageKeywordInput,
  RemovePackageKeywordInput,
  SetPackageAuthorInput,
  SetPackageAuthorNameInput,
  SetPackageAuthorWebsiteInput,
  SetPackageCategoryInput,
  SetPackageDescriptionInput,
  SetPackageGithubUrlInput,
  SetPackageNameInput,
  SetPackageNpmUrlInput,
  vetraPackageModel,
} from "../definition.js";

export const vetraPackageBaseOperations = vetraPackageModel.module(
  "base_operations",
  {
    description:
      "Setters for the package's identity, author, keywords, and source/distribution links.",
    operations: (scopes) => ({
      setPackageName: scopes.global({
        description:
          "Set the human-readable package name shown in listings and the Connect UI.",
        input: SetPackageNameInput,
        reduce(state, input) {
          state.name = input.name;
        },
      }),
      setPackageDescription: scopes.global({
        description:
          "Set the one-paragraph summary describing what the package does.",
        input: SetPackageDescriptionInput,
        reduce(state, input) {
          state.description = input.description;
        },
      }),
      setPackageCategory: scopes.global({
        description:
          'Set the category label used to group the package in directories (e.g. "Finance", "Productivity").',
        input: SetPackageCategoryInput,
        reduce(state, input) {
          state.category = input.category;
        },
      }),
      setPackageAuthor: scopes.global({
        description:
          "Replace the author block in a single call. Either field may be omitted to clear it.",
        input: SetPackageAuthorInput,
        reduce(state, input) {
          state.author = {
            name: input.name ?? null,
            website: input.website ?? null,
          };
        },
      }),
      setPackageAuthorName: scopes.global({
        description:
          "Set only the author's display name without touching the website field.",
        input: SetPackageAuthorNameInput,
        reduce(state, input) {
          state.author.name = input.name;
        },
      }),
      setPackageAuthorWebsite: scopes.global({
        description:
          "Set only the author's website URL without touching the name field.",
        input: SetPackageAuthorWebsiteInput,
        reduce(state, input) {
          state.author.website = input.website;
        },
      }),
      addPackageKeyword: scopes.global({
        description:
          "Append a search keyword. Caller supplies a stable id so the entry can be removed later.",
        input: AddPackageKeywordInput,
        reduce(state, input) {
          // Check for duplicate ID
          const existingId = state.keywords.find(
            (keyword) => keyword.id === input.id,
          );
          if (existingId) {
            throw new Error(`Keyword with id "${input.id}" already exists`);
          }

          state.keywords.push(input);
        },
      }),
      removePackageKeyword: scopes.global({
        description:
          "Remove a keyword by its id. No-op if the id does not exist.",
        input: RemovePackageKeywordInput,
        reduce(state, input) {
          state.keywords = state.keywords.filter(
            (keyword) => keyword.id !== input.id,
          );
        },
      }),
      setPackageGithubUrl: scopes.global({
        description:
          "Set the public source code URL (typically a GitHub repository).",
        input: SetPackageGithubUrlInput,
        reduce(state, input) {
          state.githubUrl = input.url;
        },
      }),
      setPackageNpmUrl: scopes.global({
        description:
          "Set the published npm package URL once the package has been released.",
        input: SetPackageNpmUrlInput,
        reduce(state, input) {
          state.npmUrl = input.url;
        },
      }),
    }),
  },
);
