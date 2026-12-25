# rushhour report

Evidence in this report is static or config-only. No runtime or production measurements were collected.

## Resolved
- No findings resolved since the last run.

## Open
### /
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/components/MealCaptureModal.tsx:253; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.

## Needs review
- unbounded-promise-all at src/components/AppShell.tsx:354: its file changed since the last run.
- unbounded-promise-all at src/lib/calibration.ts:221: its file changed since the last run.
- unbounded-promise-all at src/lib/sync.ts:184: its file changed since the last run.

## Not yet
- scale-compute: scale target is unset; no recommendation is made.
- scale-data-architecture: scale target is unset; no recommendation is made.
- scale-deploy: scale target is unset; no recommendation is made.
- scale-integration: scale target is unset; no recommendation is made.
- scale-slo: scale target is unset; no recommendation is made.

## Advisory

## Unverified
- ci-build-cache: planned static detector; no pass is claimed.
- cold-start-weight: planned static detector; no pass is claimed.
- conditional-requests: planned static detector; no pass is claimed.
- cors-preflight-cache: planned static detector; no pass is claimed.
- cron-hygiene: planned static detector; no pass is claimed.
- function-limits: planned static detector; no pass is claimed.
- graceful-shutdown: planned static detector; no pass is claimed.
- http2-tls-config: planned static detector; no pass is claimed.
- invocation-volume: planned static detector; no pass is claimed.
- k8s-resources: planned static detector; no pass is claimed.
- migration-tracking: planned static detector; no pass is claimed.
- no-error-tracking: planned static detector; no pass is claimed.
- no-metrics: planned static detector; no pass is claimed.
- no-rum: planned static detector; no pass is claimed.
- no-tracing: planned static detector; no pass is claimed.
- proxy-config: planned static detector; no pass is claimed.
- redis-config: planned static detector; no pass is claimed.
- response-compression: planned static detector; no pass is claimed.
- cache-control-config: planned static detector; no pass is claimed.
- cache-key-composition: planned static detector; no pass is claimed.
- cache-stampede: planned static detector; no pass is claimed.
- cdn-static-assets: planned static detector; no pass is claimed.
- cost-signals: planned static detector; no pass is claimed.
- css-bloat: planned static detector; no pass is claimed.
- eager-heavy-components: planned static detector; no pass is claimed.
- expensive-joins: planned static detector; no pass is claimed.
- font-loading: planned static detector; no pass is claimed.
- hot-data-uncached: planned static detector; no pass is claimed.
- http-keepalive: planned static detector; no pass is claimed.
- hydration-mismatch: planned static detector; no pass is claimed.
- idempotency-missing: planned static detector; no pass is claimed.
- index-coverage: planned static detector; no pass is claimed.
- instance-local-cache: planned static detector; no pass is claimed.
- large-component-trees: planned static detector; no pass is claimed.
- large-payloads: planned static detector; no pass is claimed.
- layout-shift-risks: planned static detector; no pass is claimed.
- layout-thrashing: planned static detector; no pass is claimed.
- locking-patterns: planned static detector; no pass is claimed.
- logging-hygiene: planned static detector; no pass is claimed.
- memory-leak-patterns: planned static detector; no pass is claimed.
- memory-per-request: planned static detector; no pass is claimed.
- missing-bulk-ops: planned static detector; no pass is claimed.
- missing-code-splitting: planned static detector; no pass is claimed.
- no-optimistic-update: planned static detector; no pass is claimed.
- no-rate-limit: planned static detector; no pass is claimed.
- non-sargable-queries: planned static detector; no pass is claimed.
- prefetch-opportunities: planned static detector; no pass is claimed.
- prepared-statements: planned static detector; no pass is claimed.
- prompt-caching: planned static detector; no pass is claimed.
- queue-patterns: planned static detector; no pass is claimed.
- rag-efficiency: planned static detector; no pass is claimed.
- read-before-write: planned static detector; no pass is claimed.
- read-modify-write-race: planned static detector; no pass is claimed.
- redis-client-reuse: planned static detector; no pass is claimed.
- refetch-unchanged: planned static detector; no pass is claimed.
- render-time-compute: planned static detector; no pass is claimed.
- request-batching: planned static detector; no pass is claimed.
- rerender-hotspots: planned static detector; no pass is claimed.
- resource-cleanup: planned static detector; no pass is claimed.
- slow-work-in-handler: planned static detector; no pass is claimed.
- stream-config: planned static detector; no pass is claimed.
- token-budget: planned static detector; no pass is claimed.
- tool-call-waterfall: planned static detector; no pass is claimed.
- transaction-boundaries: planned static detector; no pass is claimed.
- unnecessary-count: planned static detector; no pass is claimed.
- unnecessary-polling: planned static detector; no pass is claimed.
- unsafe-migration: planned static detector; no pass is claimed.
- unused-dependencies: planned static detector; no pass is claimed.
- upstream-failure-handling: planned static detector; no pass is claimed.
- webhook-handling: planned static detector; no pass is claimed.
- websocket-patterns: planned static detector; no pass is claimed.
- measure-db: requires human or CI measurement; see scripts/measure/README.md.
- measure-latency: requires human or CI measurement; see scripts/measure/README.md.
- measure-prod-telemetry: requires human or CI measurement; see scripts/measure/README.md.
- measure-runtime: requires human or CI measurement; see scripts/measure/README.md.
- measure-web-vitals: requires human or CI measurement; see scripts/measure/README.md.
- manual-checks: MANUAL review required; no automatic pass is claimed.

## Waived

## Coverage
- Catalog: 301/301 items across 122 families.
- D1 implemented: 28 detector families; route budgets are tracked separately.
- Routes inventoried: 2.
- Security pack: 10 catalog entries, not audited.
- Not-a-check items: 6; never scored.
- D2 static detectors: 2 implemented; 71 remain unverified.

## New since last run
- Nothing new.

## Route budgets
- No route metrics increased beyond their saved ratchets.
