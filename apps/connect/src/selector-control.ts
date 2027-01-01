interface SelectorControl {
  readonly kind: "open" | "release" | "lost";
  readonly id: number;
}

export function selectorControl({
  data,
  ports,
}: MessageEvent<unknown>): SelectorControl | undefined {
  if (
    data &&
    typeof data === "object" &&
    "id" in data &&
    "kind" in data &&
    Object.keys(data).length === 2
  ) {
    const { id, kind } = data;
    if (
      typeof id === "number" &&
      Number.isSafeInteger(id) &&
      id > 0 &&
      (kind === "open" || kind === "release" || kind === "lost") &&
      ports.length === (kind === "open" ? 1 : 0)
    )
      return { kind, id };
  }
  for (const port of ports) port.close();
}
