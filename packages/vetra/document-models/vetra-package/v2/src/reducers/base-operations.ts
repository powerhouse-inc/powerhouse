import type { VetraPackageBaseOperationsOperations } from "document-models/vetra-package/v2";

export const vetraPackageBaseOperationsOperations: VetraPackageBaseOperationsOperations =
  {
    setPackageNameOperation(state, action, _dispatch) {
      state.name = action.input.name;
    },
    setPackageDescriptionOperation(state, action, _dispatch) {
      state.description = action.input.description;
    },
    setPackageCategoryOperation(state, action, _dispatch) {
      state.category = action.input.category;
    },
    setPackageAuthorOperation(state, action, _dispatch) {
      state.author = {
        name: action.input.name ?? null,
        website: action.input.website ?? null,
      };
    },
    setPackageAuthorNameOperation(state, action, _dispatch) {
      state.author.name = action.input.name;
    },
    setPackageAuthorWebsiteOperation(state, action, _dispatch) {
      state.author.website = action.input.website;
    },
    addPackageKeywordOperation(state, action, _dispatch) {
      // Check for duplicate ID
      const existingId = state.keywords.find(
        (keyword) => keyword.id === action.input.id,
      );
      if (existingId) {
        throw new Error(`Keyword with id "${action.input.id}" already exists`);
      }

      state.keywords.push(action.input);
    },
    removePackageKeywordOperation(state, action, _dispatch) {
      state.keywords = state.keywords.filter(
        (keyword) => keyword.id !== action.input.id,
      );
    },
    setPackageGithubUrlOperation(state, action, _dispatch) {
      state.githubUrl = action.input.url;
    },
    setPackageNpmUrlOperation(state, action, _dispatch) {
      state.npmUrl = action.input.url;
    },
    setAppDidOperation(state, action) {
      // Write-once: the founding DID is the app's identity for its whole life.
      // Setting the same DID again changes nothing and is allowed.
      const appDid = action.input.appDid.trim();
      if (!appDid) {
        throw new Error("Reducer error: appDid must not be empty");
      }
      if (state.appDid && state.appDid !== appDid) {
        throw new Error(
          `Reducer error: appDid is already set to ${state.appDid}`,
        );
      }
      state.appDid = appDid;
    },
  };
