export function deployment(collectorUrl) {
  return {
    liveness: "/health",
    readiness: "/ready",
    env: {
      OTEL_EXPORTER_OTLP_ENDPOINT: collectorUrl,
      OTEL_SERVICE_NAME: "dispatch-api",
    },
  };
}
