export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type Sha256Digest = `sha256:${string}`;

export type DefinitionSource = {
  readonly specifier: `./${string}`;
  readonly exportPath?: readonly string[];
};

export type DefinitionDiagnosticSeverity = "error" | "warning";

export type DefinitionDiagnosticPhase =
  | "configuration"
  | "import"
  | "definition"
  | "composition"
  | "authorization"
  | "typecheck"
  | "package"
  | "replay";

export type DefinitionKind =
  | "document-model"
  | "subgraph"
  | "scalar"
  | "package";

export type DefinitionRef = {
  readonly kind: DefinitionKind;
  readonly key: string;
  readonly version?: number;
};

export type DefinitionPath = readonly (string | number)[];

export type DefinitionRelatedLocation = {
  readonly source?: DefinitionSource;
  readonly path: DefinitionPath;
  readonly message: string;
};

export type DefinitionDiagnostic = {
  readonly code: `PH-${string}`;
  readonly severity: DefinitionDiagnosticSeverity;
  readonly phase: DefinitionDiagnosticPhase;
  readonly source?: DefinitionSource;
  readonly definition?: DefinitionRef;
  readonly path: DefinitionPath;
  readonly message: string;
  readonly expected?: string;
  readonly received?: string;
  readonly repair: string;
  readonly related?: readonly DefinitionRelatedLocation[];
};

export type GraphQLNameNode = {
  readonly kind: "Name";
  readonly value: string;
};

export type GraphQLNamedTypeNode = {
  readonly kind: "NamedType";
  readonly name: GraphQLNameNode;
};

export type GraphQLListTypeNode = {
  readonly kind: "ListType";
  readonly type: GraphQLTypeNode;
};

export type GraphQLNonNullTypeNode = {
  readonly kind: "NonNullType";
  readonly type: GraphQLNamedTypeNode | GraphQLListTypeNode;
};

export type GraphQLTypeNode =
  | GraphQLNamedTypeNode
  | GraphQLListTypeNode
  | GraphQLNonNullTypeNode;

export type GraphQLStringValueNode = {
  readonly kind: "StringValue";
  readonly value: string;
  readonly block?: boolean;
};

export type GraphQLConstValueNode =
  | { readonly kind: "IntValue"; readonly value: string }
  | { readonly kind: "FloatValue"; readonly value: string }
  | GraphQLStringValueNode
  | { readonly kind: "BooleanValue"; readonly value: boolean }
  | { readonly kind: "NullValue" }
  | { readonly kind: "EnumValue"; readonly value: string }
  | {
      readonly kind: "ListValue";
      readonly values: readonly GraphQLConstValueNode[];
    }
  | {
      readonly kind: "ObjectValue";
      readonly fields: readonly GraphQLObjectFieldNode[];
    };

export type GraphQLObjectFieldNode = {
  readonly kind: "ObjectField";
  readonly name: GraphQLNameNode;
  readonly value: GraphQLConstValueNode;
};

export type GraphQLArgumentNode = {
  readonly kind: "Argument";
  readonly name: GraphQLNameNode;
  readonly value: GraphQLConstValueNode;
};

export type GraphQLDirectiveNode = {
  readonly kind: "Directive";
  readonly name: GraphQLNameNode;
  readonly arguments: readonly GraphQLArgumentNode[];
};

export type GraphQLInputValueDefinitionNode = {
  readonly kind: "InputValueDefinition";
  readonly description?: GraphQLStringValueNode;
  readonly name: GraphQLNameNode;
  readonly type: GraphQLTypeNode;
  readonly defaultValue?: GraphQLConstValueNode;
  readonly directives: readonly GraphQLDirectiveNode[];
};

export type GraphQLFieldDefinitionNode = {
  readonly kind: "FieldDefinition";
  readonly description?: GraphQLStringValueNode;
  readonly name: GraphQLNameNode;
  readonly arguments: readonly GraphQLInputValueDefinitionNode[];
  readonly type: GraphQLTypeNode;
  readonly directives: readonly GraphQLDirectiveNode[];
};

export type GraphQLEnumValueDefinitionNode = {
  readonly kind: "EnumValueDefinition";
  readonly description?: GraphQLStringValueNode;
  readonly name: GraphQLNameNode;
  readonly directives: readonly GraphQLDirectiveNode[];
};

type GraphQLNamedDefinitionNode = {
  readonly description?: GraphQLStringValueNode;
  readonly name: GraphQLNameNode;
  readonly directives: readonly GraphQLDirectiveNode[];
};

export type GraphQLScalarTypeDefinitionNode = GraphQLNamedDefinitionNode & {
  readonly kind: "ScalarTypeDefinition";
};

export type GraphQLObjectTypeDefinitionNode = GraphQLNamedDefinitionNode & {
  readonly kind: "ObjectTypeDefinition";
  readonly interfaces: readonly GraphQLNamedTypeNode[];
  readonly fields: readonly GraphQLFieldDefinitionNode[];
};

export type GraphQLInterfaceTypeDefinitionNode = GraphQLNamedDefinitionNode & {
  readonly kind: "InterfaceTypeDefinition";
  readonly interfaces: readonly GraphQLNamedTypeNode[];
  readonly fields: readonly GraphQLFieldDefinitionNode[];
};

export type GraphQLUnionTypeDefinitionNode = GraphQLNamedDefinitionNode & {
  readonly kind: "UnionTypeDefinition";
  readonly types: readonly GraphQLNamedTypeNode[];
};

export type GraphQLEnumTypeDefinitionNode = GraphQLNamedDefinitionNode & {
  readonly kind: "EnumTypeDefinition";
  readonly values: readonly GraphQLEnumValueDefinitionNode[];
};

export type GraphQLInputObjectTypeDefinitionNode =
  GraphQLNamedDefinitionNode & {
    readonly kind: "InputObjectTypeDefinition";
    readonly fields: readonly GraphQLInputValueDefinitionNode[];
  };

export type GraphQLOperationTypeDefinitionNode = {
  readonly kind: "OperationTypeDefinition";
  readonly operation: "query" | "mutation" | "subscription";
  readonly type: GraphQLNamedTypeNode;
};

export type GraphQLSchemaDefinitionNode = {
  readonly kind: "SchemaDefinition";
  readonly description?: GraphQLStringValueNode;
  readonly directives: readonly GraphQLDirectiveNode[];
  readonly operationTypes: readonly GraphQLOperationTypeDefinitionNode[];
};

export type GraphQLDirectiveDefinitionNode = {
  readonly kind: "DirectiveDefinition";
  readonly description?: GraphQLStringValueNode;
  readonly name: GraphQLNameNode;
  readonly arguments: readonly GraphQLInputValueDefinitionNode[];
  readonly repeatable: boolean;
  readonly locations: readonly GraphQLNameNode[];
};

export type GraphQLTypeSystemDefinitionNode =
  | GraphQLSchemaDefinitionNode
  | GraphQLScalarTypeDefinitionNode
  | GraphQLObjectTypeDefinitionNode
  | GraphQLInterfaceTypeDefinitionNode
  | GraphQLUnionTypeDefinitionNode
  | GraphQLEnumTypeDefinitionNode
  | GraphQLInputObjectTypeDefinitionNode
  | GraphQLDirectiveDefinitionNode;

export type GraphQLTypeSystemExtensionNode =
  | (Omit<GraphQLSchemaDefinitionNode, "kind" | "description"> & {
      readonly kind: "SchemaExtension";
    })
  | (Omit<GraphQLScalarTypeDefinitionNode, "kind" | "description"> & {
      readonly kind: "ScalarTypeExtension";
    })
  | (Omit<GraphQLObjectTypeDefinitionNode, "kind" | "description"> & {
      readonly kind: "ObjectTypeExtension";
    })
  | (Omit<GraphQLInterfaceTypeDefinitionNode, "kind" | "description"> & {
      readonly kind: "InterfaceTypeExtension";
    })
  | (Omit<GraphQLUnionTypeDefinitionNode, "kind" | "description"> & {
      readonly kind: "UnionTypeExtension";
    })
  | (Omit<GraphQLEnumTypeDefinitionNode, "kind" | "description"> & {
      readonly kind: "EnumTypeExtension";
    })
  | (Omit<GraphQLInputObjectTypeDefinitionNode, "kind" | "description"> & {
      readonly kind: "InputObjectTypeExtension";
    });

export type LocationFreeGraphQLDocumentNode = {
  readonly kind: "Document";
  readonly definitions: readonly (
    | GraphQLTypeSystemDefinitionNode
    | GraphQLTypeSystemExtensionNode
  )[];
};

export type SchemaFirstGraphQLDocumentCompatibility = {
  readonly kind: "graphql-ast-v1";
  readonly document: LocationFreeGraphQLDocumentNode;
  readonly preserveDefinitionOrder: true;
};

export type GraphQLBuiltInScalarName =
  | "ID"
  | "String"
  | "Boolean"
  | "Int"
  | "Float";

/** The catalog scalars a document model or subgraph may reference. */
export type PowerhouseScalarName =
  | "PHID"
  | "OID"
  | "OLabel"
  | "Currency"
  | "EmailAddress"
  | "EthereumAddress"
  | "URL"
  | "Date"
  | "DateTime"
  | "Amount_Money"
  | "Amount_Percentage"
  | "Amount_Tokens"
  | "Amount"
  | "Amount_Fiat"
  | "Amount_Crypto"
  | "Amount_Currency"
  | "Address"
  | "AttachmentRef"
  | "Unknown"
  | "Upload";

/** Catalog scalars only the reactor host declares. A subgraph can reference one; a document model cannot. */
export type InternalScalarName = "JSONObject";

/** Every catalog scalar, author-facing and internal. */
export type CatalogScalarName = PowerhouseScalarName | InternalScalarName;

export type ScalarName = GraphQLBuiltInScalarName | PowerhouseScalarName;

export type ScalarRepresentation =
  | "string"
  | "number"
  | "boolean"
  | "json-object"
  | "json"
  | "opaque";

/** The validation and coercion rules of the `document-model/scalars` catalog. */
export type ScalarValidationProfile = "catalog-v1";

export type ScalarGraphQLProfile = "legacy-graphql-default-v1" | "catalog-v1";

/**
 * A scalar as a stored definition records it. `document-model/scalars`'
 * `ScalarDefinition` is the runtime declaration it is made from.
 */
export type StoredScalarDefinition = {
  readonly kind: "powerhouse.scalar";
  readonly formatVersion: 1;
  /**
   * Any GraphQL name. A catalog scalar uses a `PowerhouseScalarName`; a
   * package scalar uses any other name that is not a GraphQL built-in.
   */
  readonly name: string;
  readonly representation: ScalarRepresentation;
  readonly description: string;
  readonly coercion: { readonly source: "derived" | "explicit" };
  readonly coercionProfile: ScalarValidationProfile;
};

export type ScalarTypeReferenceDefinition = {
  readonly kind: "scalar";
  /**
   * A `ScalarName`, or a package scalar that the enclosing definition's
   * `scalars` list declares.
   */
  readonly name: string;
  readonly required: boolean;
};

export type NamedTypeReferenceDefinition = {
  readonly kind: "named";
  readonly name: string;
  readonly required: boolean;
};

export type ListTypeReferenceDefinition = {
  readonly kind: "list";
  readonly required: boolean;
  readonly item: TypeReferenceDefinition;
};

export type TypeReferenceDefinition =
  | ScalarTypeReferenceDefinition
  | NamedTypeReferenceDefinition
  | ListTypeReferenceDefinition;

export type DirectiveUseDefinition = {
  readonly name: string;
  readonly arguments: readonly {
    readonly name: string;
    readonly value: JsonValue;
  }[];
};

export type FieldDefinition = {
  readonly key: string;
  readonly name: string;
  readonly description: string | null;
  readonly deprecated: string | null;
  readonly args?: readonly InputFieldDefinition[];
  readonly type: TypeReferenceDefinition;
  readonly directives?: readonly DirectiveUseDefinition[];
};

export type InputFieldDefinition = Omit<FieldDefinition, "args"> &
  ({ readonly defaultValue?: never } | { readonly defaultValue: JsonValue });

export type EnumValueDefinition = {
  readonly name: string;
  readonly description: string | null;
  readonly deprecated: string | null;
  readonly directives?: readonly DirectiveUseDefinition[];
};

export type EnumTypeDefinition = {
  readonly kind: "enum";
  readonly name: string;
  readonly description: string | null;
  readonly values: readonly EnumValueDefinition[];
};

export type ObjectTypeDefinition = {
  readonly kind: "object";
  readonly name: string;
  readonly description: string | null;
  readonly implements?: readonly string[];
  readonly fields: readonly FieldDefinition[];
  /** Only a subgraph's federation entity has these: its `@key` uses. */
  readonly directives?: readonly DirectiveUseDefinition[];
};

export type InterfaceTypeDefinition = {
  readonly kind: "interface";
  readonly name: string;
  readonly description: string | null;
  readonly implements?: readonly string[];
  readonly fields: readonly FieldDefinition[];
};

export type InputTypeDefinition = {
  readonly kind: "input";
  readonly name: string;
  readonly description: string | null;
  readonly unknownKeys: "preserve" | "reject";
  readonly fields: readonly InputFieldDefinition[];
};

export type UnionTypeDefinition = {
  readonly kind: "union";
  readonly name: string;
  readonly description: string | null;
  readonly members: readonly string[];
};

export type NamedGraphQLTypeDefinition =
  | EnumTypeDefinition
  | ObjectTypeDefinition
  | InterfaceTypeDefinition
  | InputTypeDefinition
  | UnionTypeDefinition;

type CatalogScalarImplementationReference<TName extends CatalogScalarName> = {
  [Name in TName]: {
    readonly name: Name;
    readonly implementation: `powerhouse.catalog#${Name}`;
  };
}[TName];

export type CatalogScalarReferenceDefinition =
  CatalogScalarImplementationReference<PowerhouseScalarName> & {
    readonly coercionProfile: ScalarValidationProfile;
  };

/**
 * The package that ships the definition declares this scalar with `defineScalar`.
 */
export type PackageScalarReferenceDefinition = {
  readonly name: string;
  readonly implementation: `package#${string}`;
  readonly coercionProfile: ScalarValidationProfile;
  readonly definition: StoredScalarDefinition;
};

export type DocumentScalarReferenceDefinition =
  | CatalogScalarReferenceDefinition
  | PackageScalarReferenceDefinition;

export type DefinitionExample = {
  readonly id: string;
  readonly key: string;
  readonly value: string;
};

export type MaterializedStateDefinition = {
  readonly schema: string;
  readonly initialValue: string;
  readonly examples: readonly Omit<DefinitionExample, "key">[];
};

export type NonEmptyStateDefinition = {
  readonly root: NamedTypeReferenceDefinition;
  readonly initialValue: JsonValue;
  readonly examples: readonly DefinitionExample[];
  readonly unknownKeys: "preserve";
  readonly materialized: MaterializedStateDefinition;
};

export type EmptyLocalStateDefinition = {
  readonly root: null;
  readonly initialValue: Readonly<Record<string, never>>;
  readonly examples: readonly DefinitionExample[];
  readonly unknownKeys: "preserve";
  readonly materialized: MaterializedStateDefinition & {
    readonly schema: "";
  };
};

export type StateDefinition =
  | NonEmptyStateDefinition
  | EmptyLocalStateDefinition;

export type CompiledErrorDefinition = {
  readonly id: string;
  readonly key: string;
  readonly code: string | null;
  readonly name: string | null;
  readonly description: string | null;
  readonly template: string | null;
};

export type DocumentModelOperationDefinition = {
  readonly id: string;
  readonly key: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly actionType: string;
  readonly creatorKey: string;
  readonly scope: "global" | "local" | "document";
  readonly input: InputTypeDefinition | null;
  readonly errors: readonly CompiledErrorDefinition[];
  readonly examples: readonly DefinitionExample[];
  readonly template: string | null;
  readonly reducer: string | null;
};

export type DocumentModelModuleDefinition = {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly description: string | null;
  readonly operations: readonly DocumentModelOperationDefinition[];
};

export type DocumentModelSpecificationDefinition = {
  readonly version: number;
  readonly scalars: readonly DocumentScalarReferenceDefinition[];
  readonly graphQLCompatibility: SchemaFirstGraphQLDocumentCompatibility | null;
  readonly types: readonly NamedGraphQLTypeDefinition[];
  readonly state: {
    readonly global: NonEmptyStateDefinition;
    readonly local: StateDefinition;
  };
  readonly modules: readonly DocumentModelModuleDefinition[];
  readonly changeLog: readonly string[];
};

export type DocumentModelDefinition = {
  readonly kind: "powerhouse.document-model";
  readonly formatVersion: 1;
  readonly compatibility: {
    readonly identity: "derived-v1" | "explicit-schema-first";
    readonly scalarCoercion: ScalarValidationProfile;
    readonly serialization: "canonical-v1" | "explicit-schema-first";
  };
  readonly model: {
    readonly documentType: string;
    readonly graphQLName: string;
    readonly name: string;
    readonly description: string;
    readonly extension: string;
    readonly author: {
      readonly name: string;
      readonly website: string | null;
    };
  };
  readonly specifications: readonly DocumentModelSpecificationDefinition[];
};

export type DefinitionCheckProfile = "edit" | "release";

/**
 * The document model sources a check or inspection read. Discovery lists
 * each model directory's entry module (`defineDocumentModel`) and stored specification
 * (legacy); `request` means a caller named the modules itself.
 */
export type DefinitionSourceSet = {
  readonly origin: "discovery" | "request";
  /** The package-relative directory discovery read. */
  readonly documentModelsDir: `./${string}`;
  readonly digest: Sha256Digest;
  /** Entry modules, sorted. */
  readonly sources: readonly DefinitionSource[];
  /** Legacy stored specifications, sorted. */
  readonly stored: readonly DefinitionSource[];
};

export type DefinitionCompatibilitySelection = {
  readonly identity: "derived-v1" | "explicit-schema-first";
  readonly serialization: "canonical-v1" | "explicit-schema-first";
  readonly paths: {
    readonly ids: readonly string[];
    readonly names: readonly string[];
    readonly serialization: readonly string[];
  };
};

export type DefinitionCheckReport = {
  readonly kind: "powerhouse.definition-check";
  readonly formatVersion: 3;
  readonly profile: DefinitionCheckProfile;
  readonly indexRequirements?: {
    readonly audiences: readonly string[];
    readonly publications: readonly (readonly [
      subgraph: string,
      coordinate: string,
    ])[];
    readonly capabilities: readonly string[];
    readonly limits: Readonly<Record<string, number>>;
  };
  readonly sourceSet: DefinitionSourceSet;
  readonly definitions: readonly (DefinitionRef & {
    readonly digest?: Sha256Digest;
    readonly source: DefinitionSource;
    readonly compatibility?: DefinitionCompatibilitySelection;
  })[];
  readonly diagnostics: readonly DefinitionDiagnostic[];
  readonly summary: {
    readonly errors: number;
    readonly warnings: number;
  };
} & (
  | {
      readonly status: "ok" | "invalid" | "failed";
      readonly skipReason?: never;
    }
  | {
      readonly status: "skipped";
      readonly skipReason: DefinitionCheckSkipReason;
    }
);

/** The package has no document model directory to check. */
export type DefinitionCheckSkipReason = "no-document-models";

/**
 * `fieldName` is `null` for a resolver bound to a type rather than a field.
 */
export type ResolverCoordinateDefinition = {
  readonly typeName: string;
  readonly fieldName: string | null;
  readonly resolverKind:
    | "field"
    | "subscribe"
    | "resolve"
    | "resolveType"
    | "isTypeOf"
    | "enum"
    | "scalar";
};

export type SubgraphIndexLimit =
  | { readonly all: true; readonly max: number }
  | {
      readonly argument: string;
      readonly max: number;
      readonly omitted?: "all" | number;
      readonly null?: "all" | number;
    };

export type SubgraphIndexProjectionPath =
  | readonly ["key", number]
  | readonly ["value", string]
  | readonly ["documentId" | "branch" | "itemId" | "arm"];

export type SubgraphIndexBindingDefinition = {
  readonly container: string;
  readonly typeName: string;
  readonly fieldName: string;
} & (
  | { readonly role: "container" }
  | { readonly role: "constant"; readonly constant: string | number | boolean }
  | {
      readonly role: "data";
      /** Null denotes the declaring package, resolved by the host on admission. */
      readonly plan:
        | readonly [string, number, string]
        | readonly [string | null, string];
      readonly planDigest: string;
      readonly scope: Readonly<Record<string, string>>;
      readonly keyNames: readonly string[];
      readonly armTypes?: readonly string[];
      readonly audience?: string;
      readonly arguments: Readonly<Record<string, string>>;
      readonly result: JsonValue;
      readonly list?: {
        readonly limit: SubgraphIndexLimit;
        readonly mapper: Sha256Digest;
        readonly projection: Readonly<
          Record<string, SubgraphIndexProjectionPath>
        >;
      };
    }
);

export type SubgraphEntryAccess =
  | { readonly kind: "manual" }
  | {
      readonly kind: "index";
      readonly binding: string;
      readonly role: SubgraphIndexBindingDefinition["role"];
    };

type SubgraphRootEntryBase = {
  /** The author's key, which is stable across a GraphQL name change. */
  readonly key: string;
  readonly fieldName: string;
  readonly description: string | null;
  readonly deprecated: string | null;
  readonly args: readonly InputFieldDefinition[];
  readonly returns: TypeReferenceDefinition;
  readonly access: SubgraphEntryAccess;
};

export type SubgraphEntryDefinition =
  | ({ readonly kind: "query" } & SubgraphRootEntryBase)
  | ({ readonly kind: "mutation" } & SubgraphRootEntryBase)
  | ({ readonly kind: "subscription" } & SubgraphRootEntryBase)
  | {
      readonly kind: "computed-field";
      readonly typeName: string;
      readonly fieldName: string;
      readonly access: SubgraphEntryAccess;
    }
  | {
      readonly kind: "resolve-type";
      readonly typeName: string;
      readonly access: SubgraphEntryAccess;
    }
  | {
      readonly kind: "is-type-of";
      readonly typeName: string;
      readonly access: SubgraphEntryAccess;
    };

/** A subgraph may also reference the internal scalars the host declares. */
export type SubgraphScalarReferenceDefinition =
  | (CatalogScalarImplementationReference<CatalogScalarName> & {
      readonly graphQLProfile: "legacy-graphql-default-v1";
    })
  | {
      readonly name: string;
      readonly implementation: `package#${string}`;
      readonly graphQLProfile: "declared-coercion-v1";
      readonly definition: StoredScalarDefinition;
    };

export type SubgraphDefinitionBase = {
  readonly kind: "powerhouse.subgraph";
  readonly formatVersion: 1 | 2;
  /** The instance and route segment name, not a new global identity. */
  readonly name: string;
  readonly compositionPolicy: "host-current";
  readonly federationProfile: "host-current";
};

export type SubgraphDefinition = SubgraphDefinitionBase &
  (
    | {
        readonly schemaKind: "typed";
        readonly hasSubscriptions: boolean;
        readonly types: readonly NamedGraphQLTypeDefinition[];
        readonly entries: readonly SubgraphEntryDefinition[];
        readonly indexBindings?: Readonly<
          Record<string, SubgraphIndexBindingDefinition>
        >;
        readonly publicationSignature?: Sha256Digest;
        readonly scalars: readonly SubgraphScalarReferenceDefinition[];
        /** The descriptions of the root types that have one. */
        readonly rootDescriptions?: {
          readonly [Name in "Query" | "Mutation" | "Subscription"]?: string;
        };
        /**
         * Every emitted definition name appears once, including roots and
         * scalars. This order preserves the authored schema's print order.
         */
        readonly definitionOrder: readonly string[];
      }
    | {
        readonly schemaKind: "graphql-ast-compat";
        /**
         * `null` records runtime `undefined`. Both `null` and `false` disable
         * subscriptions, but compatibility must preserve their distinct values.
         */
        readonly hasSubscriptions: boolean | null;
        readonly document: LocationFreeGraphQLDocumentNode;
        readonly resolverCoordinates: readonly ResolverCoordinateDefinition[];
        readonly access: "manual";
      }
  );
