/** Finds the schema-first subgraph class of index.ts and reads its members. */
import { REACTOR_API_PACKAGE } from "@powerhousedao/shared/clis";
import {
  type ClassDeclaration,
  Node,
  type PropertyDeclaration,
  type SourceFile,
  SyntaxKind,
} from "ts-morph";
import { join, relative, resolve, sep } from "node:path";
import { legacySubgraphContent } from "../../utils/subgraph-dir-content.js";
import {
  importOf,
  type Input,
  lineOf,
  refuse,
  Refused,
  stringValue,
  unwrap,
} from "./context.js";

const SUBGRAPH_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

const REMOVED_FIELDS = new Set([
  "name",
  "typeDefs",
  "resolvers",
  "hasSubscriptions",
]);

export function subgraphClass(
  input: Input,
  index: SourceFile,
): ClassDeclaration {
  const path = `${input.dir}/index.ts`;
  const content = directoryContent(input);
  if (content.kind === "index-subgraph") {
    throw new Refused(
      {
        file: path,
        line: content.line,
        reason:
          "The subgraph is built with defineIndexSubgraph, a legacy subgraph that ph migrate cannot convert yet. Its per-field readable-documents access, which wraps each query handler, has no equivalent in a `Subgraph` class.",
        repair: "Leave this subgraph as it is. The host serves it unchanged.",
      },
      "index-subgraph",
    );
  }
  const classes = index
    .getClasses()
    .filter((cls) => cls.getExtends() && cls.isExported());
  const subgraphs = classes.filter((cls) => {
    const base = unwrap(cls.getExtends()!.getExpression());
    if (!Node.isIdentifier(base)) return false;
    const binding = importOf(index, base.getText());
    return (
      binding?.specifier === REACTOR_API_PACKAGE &&
      binding.imported === "BaseSubgraph" &&
      !binding.typeOnly
    );
  });
  if (subgraphs.length === 0) {
    const other = classes.at(0);
    switch (content.kind) {
      case "plain-object":
      case "helpers":
        throw new Refused(
          {
            file: path,
            line: 1,
            reason: "index.ts exports no subgraph class.",
            repair:
              "Name a directory that holds a subgraph, or move the helpers out of subgraphs/.",
          },
          "no-subgraph-class",
        );
      case "legacy-class":
        if (content.outside !== undefined) {
          refuse(
            path,
            content.outside.line,
            `index.ts exports ${content.outside.name} from ${content.outside.specifier}, outside ${input.dir}, so it is not converted here.`,
            "Move the subgraph class into this directory, or convert it by hand.",
          );
        }
        return refuse(
          path,
          other === undefined ? 1 : lineOf(other),
          other === undefined
            ? "index.ts exports no class that extends BaseSubgraph."
            : `${other.getName() ?? "The class"} extends ${other.getExtends()!.getExpression().getText()}, not BaseSubgraph from ${REACTOR_API_PACKAGE}. Only a class that extends BaseSubgraph directly converts.`,
          "Convert the subgraph by hand, or make it extend BaseSubgraph directly.",
        );
      default:
        content satisfies never;
    }
  }
  if (subgraphs.length > 1) {
    refuse(
      path,
      lineOf(subgraphs[1]),
      "index.ts exports more than one BaseSubgraph class.",
      "Move each subgraph into its own directory under subgraphs/.",
    );
  }
  const [cls] = subgraphs;
  if (cls.getName() === undefined) {
    refuse(
      path,
      lineOf(cls),
      "The subgraph class has no name, which the builder type of a `Subgraph` class needs.",
      "Name the class.",
    );
  }
  if (cls.getTypeParameters().length > 0 || cls.isAbstract()) {
    refuse(
      path,
      lineOf(cls),
      "A generic or abstract subgraph class cannot be converted to a `Subgraph` class, whose builder is typed by the concrete class.",
      "Convert the subgraph by hand.",
    );
  }
  return cls;
}

/** What the directory holds, read from `input.files` as if they were on disk at the root. */
function directoryContent(input: Input) {
  const root = resolve(sep);
  return legacySubgraphContent(
    join(root, "subgraphs"),
    input.dir.slice("subgraphs/".length),
    (path) => input.files.get(relative(root, path).replaceAll("\\", "/")),
  );
}

export type Members = {
  readonly name: string;
  readonly typeDefs: Node;
  /** Absent once the resolvers are the class's members. */
  readonly resolvers: PropertyDeclaration | undefined;
  readonly hasSubscriptions: boolean;
  readonly hasSubscriptionsLine: number;
  readonly removed: readonly PropertyDeclaration[];
};

export function classMembers(
  cls: ClassDeclaration,
  path: string,
  inlined = false,
): Members {
  const fields = new Map<string, PropertyDeclaration>();
  for (const member of cls.getMembers()) {
    const name = Node.hasName(member) ? member.getName() : undefined;
    if (name === undefined) continue;
    const isStatic = Node.isStaticable(member) && member.isStatic();
    if (isStatic && (name === "subgraphName" || name === "getSchema")) {
      refuse(
        path,
        lineOf(member),
        `The class already declares static ${name}, which a \`Subgraph\` class uses for its own purpose.`,
        `Rename static ${name}.`,
      );
    }
    if (isStatic) continue;
    if (name === "path") {
      refuse(
        path,
        lineOf(member),
        "The class sets path, which the host injects and a `Subgraph` class cannot set.",
        "Remove the path field.",
      );
    }
    if (!REMOVED_FIELDS.has(name)) continue;
    if (!Node.isPropertyDeclaration(member)) {
      refuse(
        path,
        lineOf(member),
        `${name} is not a field with an initializer.`,
        `Declare ${name} as a field initialized with its value.`,
      );
    }
    fields.set(name, member);
  }
  for (const assignment of cls.getDescendantsOfKind(
    SyntaxKind.BinaryExpression,
  )) {
    const left = unwrap(assignment.getLeft());
    if (
      assignment.getOperatorToken().getKind() === SyntaxKind.EqualsToken &&
      Node.isPropertyAccessExpression(left) &&
      left.getExpression().getKind() === SyntaxKind.ThisKeyword &&
      REMOVED_FIELDS.has(left.getName())
    ) {
      refuse(
        path,
        lineOf(assignment),
        `The class assigns this.${left.getName()}. A \`Subgraph\` class gets its ${left.getName()} from getSchema, and the host refuses an instance that changes it.`,
        `Remove the assignment to this.${left.getName()}.`,
      );
    }
  }
  const required = (field: string) => {
    const member = fields.get(field);
    const initializer = member?.getInitializer();
    if (member === undefined || initializer === undefined) {
      refuse(
        path,
        lineOf(member ?? cls),
        `The class has no ${field} field with an initializer.`,
        `Initialize ${field} in the class body.`,
      );
    }
    return { member, initializer };
  };
  const nameField = required("name");
  const name = stringValue(nameField.initializer);
  if (name === undefined) {
    refuse(
      path,
      lineOf(nameField.member),
      "name is not a string literal, so its route cannot be known.",
      "Set name to a string literal.",
    );
  }
  if (!SUBGRAPH_NAME.test(name)) {
    refuse(
      path,
      lineOf(nameField.member),
      `The subgraph name ${JSON.stringify(name)} is not lowercase kebab-case. The subgraphName of a \`Subgraph\` class must be, and renaming it would move the route.`,
      "Leave this legacy subgraph as it is, or rename it to lowercase kebab-case first and update its clients.",
    );
  }
  const typeDefs = required("typeDefs");
  const resolvers = inlined ? undefined : required("resolvers");
  const subscriptions = fields.get("hasSubscriptions");
  let hasSubscriptions = false;
  if (subscriptions !== undefined) {
    const value = subscriptions.getInitializer();
    const kind = value === undefined ? undefined : unwrap(value).getKind();
    if (kind !== SyntaxKind.TrueKeyword && kind !== SyntaxKind.FalseKeyword) {
      refuse(
        path,
        lineOf(subscriptions),
        "hasSubscriptions is not true or false.",
        "Initialize hasSubscriptions with true or false.",
      );
    }
    hasSubscriptions = kind === SyntaxKind.TrueKeyword;
  }
  return {
    name,
    typeDefs: typeDefs.initializer,
    resolvers: resolvers?.member,
    hasSubscriptions,
    hasSubscriptionsLine: lineOf(subscriptions ?? nameField.member),
    removed: [...fields.values()],
  };
}
