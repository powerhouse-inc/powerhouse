export function deployment(collectorUrl) {
  return {
    liveness: "/health",
    readiness: "/health",
    env: {},
  };
}
