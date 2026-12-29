export function deployment(_collectorUrl) {
  return {
    liveness: "/health",
    readiness: "/health",
    env: {},
  };
}
