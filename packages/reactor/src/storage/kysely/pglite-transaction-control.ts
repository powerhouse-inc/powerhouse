// PostgreSQL's simple query protocol accepts a batch. PGlite's
// isInTransaction() follows the BEGIN command tag and misses START TRANSACTION.
export function hasTransactionControl(
  sql: string,
  batch: boolean,
  standardStrings = true,
): boolean {
  const tokens = sqlTokens(sql, standardStrings);
  const nextWord = () => {
    const token = tokens.next();
    return token.done ? undefined : token.value[0].toLowerCase();
  };
  let leading = true;
  let begin = false;
  let atomic = 0;
  for (const token of tokens) {
    const word = token[0].toLowerCase();
    if (word === ";") {
      leading = true;
      begin = false;
      continue;
    }
    // SQL function bodies can contain unquoted semicolons and a final END.
    if (begin && word === "atomic") atomic++;
    begin = word === "begin";
    if (!leading) continue;
    leading = false;
    if (word === "end" && atomic) {
      atomic--;
      continue;
    }
    switch (word) {
      case "rollback": {
        let next = nextWord();
        if (next === "work" || next === "transaction") next = nextWord();
        if (next !== "to") return true;
        break;
      }
      case "prepare":
        if (nextWord() === "transaction") return true;
        break;
      case "begin":
      case "start":
      case "commit":
      case "end":
      case "abort":
        return true;
    }
    // Kysely and pg.query use the single-statement extended protocol.
    if (!batch) break;
  }
  return false;
}

/** PostgreSQL format() template for PGlite's parameterized temporary views. */
export function liveQueryTemplate(
  sql: string,
  standardStrings: boolean,
): string {
  let start = 0;
  let result = "";
  for (const token of sqlTokens(sql, standardStrings)) {
    const parameter = token[0];
    if (!/^\$\d/.test(parameter)) continue;
    result += sql.slice(start, token.index).replaceAll("%", "%%");
    result += "%" + parameter.slice(1) + "$L";
    start = token.index + parameter.length;
  }
  return result + sql.slice(start).replaceAll("%", "%%");
}

function* sqlTokens(
  sql: string,
  standardStrings: boolean,
): Generator<RegExpExecArray, void> {
  const token =
    /[ \t\r\n\f\v]+|--[^\r\n]*|\/\*|[eE]'|\$(?:[a-zA-Z_\u0080-\uffff][\w\u0080-\uffff]*)?\$|\$\d+|[a-zA-Z_\u0080-\uffff][\w$\u0080-\uffff]*|[\s\S]/gy;
  for (let match = token.exec(sql); match; match = token.exec(sql)) {
    const part = match[0];
    if (part.startsWith("--") || /^[ \t\r\n\f\v]/.test(part)) continue;
    if (part === "/*") {
      token.lastIndex = skipComment(sql, token.lastIndex);
      continue;
    }
    // Quoted strings and identifiers occupy a token but never start a command.
    if (part.endsWith("'") || part === '"') {
      token.lastIndex = skipQuoted(
        sql,
        token.lastIndex,
        part === '"' ? '"' : "'",
        part.length === 2 || (part === "'" && !standardStrings),
      );
    } else if (part.length > 1 && part.startsWith("$") && part.endsWith("$")) {
      const closing = sql.indexOf(part, token.lastIndex);
      token.lastIndex = closing < 0 ? sql.length : closing + part.length;
    }
    yield match;
  }
}

function skipComment(sql: string, i: number): number {
  let depth = 1;
  while (i < sql.length && depth) {
    if (sql.startsWith("/*", i)) {
      i += 2;
      depth++;
    } else if (sql.startsWith("*/", i)) {
      i += 2;
      depth--;
    } else i++;
  }
  return i;
}

function skipQuoted(
  sql: string,
  i: number,
  quote: string,
  escaped: boolean,
): number {
  while (i < sql.length) {
    const ch = sql[i++];
    if (escaped && ch === "\\") i++;
    else if (ch === quote) {
      if (sql[i] === quote) {
        i++;
        continue;
      }
      if (!escaped) break;
      // A literal continued across a newline keeps its original escape mode.
      const continuation = continuedLiteral(sql, i);
      if (continuation === undefined) break;
      i = continuation;
    }
  }
  return i;
}

// Consume each comment once. A divider made of dashes is a single line comment.
function continuedLiteral(sql: string, i: number): number | undefined {
  let newline = false;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "\n" || ch === "\r") newline = true;
    else if (sql.startsWith("--", i)) {
      i += 2;
      while (i < sql.length && sql[i] !== "\n" && sql[i] !== "\r") i++;
      continue;
    } else if (ch !== " " && ch !== "\t" && ch !== "\f" && ch !== "\v")
      return newline && ch === "'" ? i + 1 : undefined;
    i++;
  }
}
