import { compareCodeUnits } from "@powerhousedao/shared/definition/kernel";

export function shortestCycle(
  edges: ReadonlyMap<string, ReadonlySet<string>>,
): string[] | undefined {
  let shortest: string[] | undefined;
  for (const start of [...edges.keys()].sort(compareCodeUnits)) {
    const visited = new Set([start]);
    const queue = [[start]];
    for (let i = 0; i < queue.length; i++) {
      const path = queue[i];
      if (shortest && path.length + 1 >= shortest.length) break;
      for (const next of [...(edges.get(path[path.length - 1]) ?? [])].sort(
        compareCodeUnits,
      )) {
        if (next === start) {
          shortest = [...path, start];
          break;
        }
        if (!visited.has(next) && edges.has(next)) {
          visited.add(next);
          queue.push([...path, next]);
        }
      }
    }
  }
  return shortest;
}
