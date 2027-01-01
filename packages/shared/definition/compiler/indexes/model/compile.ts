import type {
  DefinitionPath,
  DocumentModelSpecificationDefinition,
} from "../../../../document-model/index.js";
import { getGlobalRegistry } from "../../../kernel/global-registry.js";
import type { IndexField, IndexPath } from "../contract.js";
import type { ModelIndexMap } from "./authoring.js";
import { array, checkName, ModelIndexError, record } from "./error.js";
import type { IndexExpression, IndexReference } from "./expressions.js";
import { indexFieldForDescriptor } from "./fields.js";
import type { ModelIndexSelector } from "./plan.js";
import { ModelReferences } from "./references.js";
import { ModelSchema } from "./schema.js";
import { assembleModelIndex, type ModelDraft } from "./validate.js";

const selectorDigests = getGlobalRegistry(
  "powerhouse.index-selector-programs.v1",
  () => new WeakMap<object, string>(),
);

/** Carries a checked program identity through the build. Only the installed executor admits executable artifacts. */
export function markModelIndexSelector<T extends (...args: never[]) => unknown>(
  select: T,
  programDigest: string,
): T {
  const known = selectorDigests.get(select);
  if (
    typeof select !== "function" ||
    !/^sha256:[a-f0-9]{64}$/.test(programDigest) ||
    (known && known !== programDigest)
  ) {
    throw new ModelIndexError(
      "REVISION",
      "Conflicting selector source or invalid program digest.",
      ["select"],
    );
  }
  selectorDigests.set(select, programDigest);
  return select;
}

function synchronous(
  input: unknown,
  path: DefinitionPath,
): asserts input is (...args: unknown[]) => unknown {
  if (
    typeof input !== "function" ||
    Object.getPrototypeOf(input) !== Function.prototype
  ) {
    throw new ModelIndexError(
      "REFERENCE",
      "Expected a synchronous callback.",
      path,
    );
  }
}

class ModelDeclarations {
  private readonly refs: ModelReferences;
  private readonly tokens = new Map<unknown, ModelDraft>();
  private readonly anchors = new Map<unknown, object | undefined>();
  constructor(private readonly schema: ModelSchema) {
    this.refs = new ModelReferences(schema);
  }
  private field(descriptor: unknown, path: DefinitionPath) {
    try {
      return indexFieldForDescriptor(
        descriptor,
        this.schema.documentType,
        this.schema.version,
      );
    } catch (error) {
      if (error instanceof ModelIndexError) throw error.at(path);
      throw error;
    }
  }
  private fields(input: unknown, path: DefinitionPath): IndexField[] {
    return array(input, path).map((descriptor, i) =>
      this.field(descriptor, [...path, i]),
    );
  }
  private token(draft: ModelDraft) {
    const step = (name: "order" | "access" | "limits") => (input: unknown) => {
      if (Object.hasOwn(draft, name) || input === undefined)
        throw new ModelIndexError(
          name === "order" ? "ORDER" : name === "limits" ? "LIMIT" : "ACCESS",
          `Declare ${name} once with explicit options.`,
          [name],
        );
      return this.token({
        ...draft,
        [name]:
          name === "limits"
            ? record(input, ["limits"], undefined, "LIMIT")
            : input,
      });
    };
    const token: object = Object.freeze({
      order: step("order"),
      access: step("access"),
      limits: step("limits"),
      ...(!draft.each &&
        !draft.selector && {
          include: (input: unknown) => {
            if (draft.values)
              throw new ModelIndexError("REFERENCE", "Declare include once.", [
                "include",
              ]);
            return this.token({
              ...draft,
              values: this.refs.expressions(input, ["include"]),
            });
          },
          where: (input: unknown) =>
            this.token({
              ...draft,
              where: [
                ...(draft.where ?? []),
                this.refs.expression(input, ["where"]),
              ],
            }),
        }),
    });
    this.tokens.set(token, draft);
    this.anchors.set(token, this.refs.each[0]);
    return token;
  }
  private key(
    input: unknown,
    expected?: readonly IndexField[],
  ): IndexExpression[] {
    const values = array(input, ["key"]);
    if (!values.length || (expected && values.length !== expected.length)) {
      throw new ModelIndexError(
        "EXPRESSION",
        "Expected one expression per declared key component.",
        ["key"],
      );
    }
    return values.map((value, i) =>
      this.refs.expression(value, ["key", i], expected?.[i]),
    );
  }
  private direct(input: unknown) {
    if (this.refs.each.length)
      throw new ModelIndexError(
        "REFERENCE",
        "Return the item's key, ID, filter and payload in its binding.",
      );
    if (
      input &&
      typeof input === "object" &&
      ("key" in input || "expression" in input)
    ) {
      const descriptor = record(input, [], ["key", "expression"], "EXPRESSION");
      if (descriptor.key === undefined || descriptor.expression === undefined) {
        const missing = descriptor.key === undefined ? "key" : "expression";
        throw new ModelIndexError(
          "INPUT",
          `Missing ${missing} in the computed index declaration.`,
          [missing],
          [],
          {
            expected: "key and expression",
            received: `missing ${missing}`,
            repair:
              "Pass a field directly with index(doc.header.name) or declare its output type with index({ key: [ph.String()], expression: doc.header.name }).",
          },
        );
      }
      const declared = this.fields(descriptor.key, ["key"]);
      const expressions = this.key(
        Array.isArray(descriptor.expression)
          ? descriptor.expression
          : [descriptor.expression],
        declared,
      );
      return this.token({ declared, expressions });
    }
    return this.token({
      expressions: this.key(Array.isArray(input) ? input : [input]),
    });
  }
  private item(input: unknown, maxPairs?: number): object {
    if (this.tokens.has(input)) {
      const draft = this.tokens.get(input)!;
      if (
        maxPairs ||
        this.anchors.get(input) !== this.refs.each[0] ||
        !draft.each ||
        draft.each.length <= this.refs.each.length
      ) {
        throw new ModelIndexError(
          "REFERENCE",
          "Only a nested index.each can return a token from an item callback.",
        );
      }
      return input as object;
    }
    const options = record(
      input,
      ["each"],
      ["id", "key", "include", "where"],
      "REFERENCE",
    );
    const expressions = this.key(options.key);
    const each = [...this.refs.each];
    const draft: ModelDraft = {
      expressions,
      each,
      ...(maxPairs !== undefined && { maxPairs }),
      ...(Object.hasOwn(options, "where") && {
        where: [this.refs.expression(options.where, ["where"])],
      }),
      ...(Object.hasOwn(options, "include") && {
        values: this.refs.expressions(options.include, ["include"]),
      }),
    };
    if (!Object.hasOwn(options, "id")) return this.token(draft);
    const ids = Array.isArray(options.id)
      ? array(options.id, ["id"], "IDENTITY")
      : [options.id];
    if (Array.isArray(options.id) !== each.length > 1)
      throw new ModelIndexError(
        "IDENTITY",
        "A nested item requires a tuple of IDs and one list requires one scalar ID.",
        ["id"],
      );
    const id = ids.map((value, i): IndexReference => {
      const ref = this.refs.expression(value, ["id", i]);
      if (ref.kind !== "reference")
        throw new ModelIndexError(
          "IDENTITY",
          "Use the stable ID field itself.",
          ["id", i],
        );
      return ref;
    });
    return this.token({ ...draft, id });
  }
  private each(list: unknown, callback?: unknown) {
    const binding = this.schema.list(this.refs.locate(list));
    const depth = this.refs.each.length;
    if (depth && binding.alias !== "item" + (depth - 1))
      throw new ModelIndexError(
        "REFERENCE",
        "Use index.pairs with an explicit maximum for independent lists.",
        binding.path,
      );
    return this.refs.withItem(binding, (item) => {
      if (callback === undefined) return this.item({ key: [item] });
      synchronous(callback, ["each"]);
      return this.item(callback(item));
    });
  }
  private pairs(
    left: unknown,
    right: unknown,
    options: unknown,
    callback: unknown,
  ) {
    if (this.refs.each.length)
      throw new ModelIndexError(
        "REFERENCE",
        "Independent lists must bind at the root.",
      );
    const a = this.schema.list(this.refs.locate(left));
    const b = this.schema.list(this.refs.locate(right));
    const { maxPairs } = record(options, ["pairs"], ["maxPairs"], "LIMIT");
    if (
      typeof maxPairs !== "number" ||
      !Number.isSafeInteger(maxPairs) ||
      maxPairs < 1
    )
      throw new ModelIndexError(
        "LIMIT",
        "Set a positive maximum for pair expansion.",
        ["pairs", "maxPairs"],
      );
    synchronous(callback, ["pairs"]);
    return this.refs.withItem(a, (x) =>
      this.refs.withItem(b, (y) => this.item(callback(x, y), maxPairs)),
    );
  }
  private match(source: unknown, input: unknown) {
    const { path, type, alias, optional } = this.refs.locate(source);
    const variants = this.schema.variants(type);
    const handlers = record(input, ["match"], variants, "PATH");
    if (!variants.length || alias !== "doc")
      throw new ModelIndexError(
        "PATH",
        "Match a union or interface with concrete schema variants.",
        path,
      );
    const arms = Object.fromEntries(
      variants.map((name) => {
        const handler = handlers[name];
        if (!Object.hasOwn(handlers, name))
          throw new ModelIndexError(
            "PATH",
            `Missing handler for variant ${name}. Return a compatible key or null.`,
            ["match", name],
          );
        synchronous(handler, ["match", name]);
        const result = this.refs.withVariant(path, name, (member) => {
          const expressions = handler(member);
          return expressions === null ? null : this.key(expressions);
        });
        return [name, result];
      }),
    );
    return this.token({ match: { path, alias, optional, arms } });
  }
  private compute(input: unknown, many: boolean) {
    const options = record(
      input,
      [],
      [
        "reads",
        "inputs",
        "revision",
        "select",
        "include",
        "key",
        ...(many ? ["id"] : []),
      ],
      "SELECTOR",
    );
    synchronous(options.select, ["select"]);
    const revision = options.revision;
    if (
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      throw new ModelIndexError(
        "REVISION",
        "Use a positive integer selector revision.",
        ["revision"],
      );
    if (Object.hasOwn(options, "inputs") === Object.hasOwn(options, "reads"))
      throw new ModelIndexError(
        "SELECTOR",
        "Declare exactly one nonempty inputs or reads projection.",
      );
    const key = this.fields(options.key, ["key"]);
    const include = Object.hasOwn(options, "include")
      ? Object.fromEntries(
          Object.entries(record(options.include, ["include"])).map(
            ([name, descriptor]) => [
              name,
              this.field(descriptor, ["include", name]),
            ],
          ),
        )
      : {};
    if (Object.hasOwn(options, "include") && !Object.keys(include).length)
      throw new ModelIndexError("SELECTOR", "Declare a nonempty payload map.", [
        "include",
      ]);
    const itemId = many
      ? Array.isArray(options.id)
        ? this.fields(options.id, ["id"])
        : this.field(options.id, ["id"])
      : undefined;
    const paths: IndexPath[] = [];
    let selection: Pick<ModelIndexSelector, "inputs" | "reads">;
    if (Object.hasOwn(options, "inputs")) {
      const entries = Object.entries(
        record(options.inputs, ["inputs"], undefined, "SELECTOR"),
      ).sort(([a], [b]) => (a < b ? -1 : 1));
      const inputs = Object.fromEntries(
        entries.map(([alias, ref]) => {
          const binding = this.refs.locate(ref);
          checkName(alias, ["inputs", alias]);
          if (binding.alias !== "doc")
            throw new ModelIndexError(
              "REFERENCE",
              "Selectors require document references.",
              binding.path,
            );
          paths.push(binding.path);
          return [alias, binding.path];
        }),
      );
      selection = { inputs };
    } else {
      const reads = array(options.reads, ["reads"], "SELECTOR")
        .map((root) => {
          if (
            typeof root !== "string" ||
            ![
              "header",
              "state.document",
              "state.global",
              "state.local",
            ].includes(root)
          )
            throw new ModelIndexError(
              "ACCESS",
              "Choose an approved metadata or state root.",
              ["reads"],
            );
          return root;
        })
        .sort();
      paths.push(...reads.map((root) => root.split(".")));
      selection = { reads };
    }
    const programDigest = selectorDigests.get(options.select);
    const selector = {
      ...selection,
      revision,
      decoder: 1,
      runtime: 1,
      signature: this.schema.signature(paths),
      ...(programDigest && { programDigest }),
    } as const;
    return this.token({
      selector,
      output: { key, include, ...(itemId && { itemId }) },
    });
  }
  declare(callback: unknown): ModelIndexMap {
    synchronous(callback, []);
    const index = Object.freeze(
      Object.assign(this.direct.bind(this), {
        each: this.each.bind(this),
        pairs: this.pairs.bind(this),
        path: this.refs.path.bind(this.refs),
        match: this.match.bind(this),
        compute: (options: unknown) => this.compute(options, false),
        computeMany: (options: unknown) => this.compute(options, true),
      }),
    );
    const result = callback(
      Object.freeze({ doc: this.refs.doc, eb: this.refs.eb, index }),
    );
    const entries = record(result, [], undefined, "REFERENCE");
    return Object.freeze(
      Object.fromEntries(
        Object.entries(entries).map(([name, token]) => {
          checkName(name, [name]);
          const draft = this.tokens.get(token);
          if (!draft)
            throw new ModelIndexError(
              "REFERENCE",
              "An index declaration must use a token from the current callback.",
              [name],
            );
          try {
            return [
              name,
              assembleModelIndex(
                this.schema.documentType,
                this.schema.version,
                name,
                draft,
                this.schema,
              ),
            ];
          } catch (error) {
            if (error instanceof ModelIndexError)
              throw error.at([name, ...error.path]);
            throw error;
          }
        }),
      ),
    );
  }
}

export function compileModelIndexes(
  documentType: string,
  spec: DocumentModelSpecificationDefinition,
  callback: unknown,
): ModelIndexMap {
  try {
    return new ModelDeclarations(new ModelSchema(documentType, spec)).declare(
      callback,
    );
  } catch (error) {
    if (error instanceof ModelIndexError) throw error;
    throw new ModelIndexError(
      "REFERENCE",
      error instanceof Error
        ? error.message
        : "Could not compile index declarations.",
    );
  }
}
