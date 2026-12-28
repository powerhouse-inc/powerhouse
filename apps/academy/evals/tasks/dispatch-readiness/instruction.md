During deployments the first few dispatchers get an empty depot even though the load balancer says the server is healthy. Update our deployment probes so traffic waits for the drive to be usable. Send reactor metrics to our collector under `dispatch-api` so the on-call team can tell whether booking writes are completing.

Edit `deploy/dispatch.js`. Our launcher calls `deployment(collectorUrl)` with the OTLP/HTTP collector's base URL. Return `{ liveness, readiness, env }`. Both probes are HTTP paths on this Switchboard. The load balancer routes on a 200 from `readiness`. It uses `liveness` only to detect a dead process.

The launcher passes the string values in `env` to `ph run switchboard dev` before startup. Keep the collector URL configurable. We need the completed reactor job counter under `dispatch-api` to increase when a Booking is created. Leave the supplied `depot` drive, Booking model and startup hook in place.
