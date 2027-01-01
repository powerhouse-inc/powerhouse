/**
 * Stands in for a client the subgraph was not given: any use names what to
 * use instead rather than failing on `undefined`.
 */
export function missingClient<TClient extends object>(
  name: string,
  hint: string,
): TClient {
  return new Proxy({} as TClient, {
    get(_target, property) {
      if (property === "then" || typeof property === "symbol") {
        return undefined;
      }
      throw new Error(`${name}.${String(property)}: ${hint}`);
    },
  });
}
