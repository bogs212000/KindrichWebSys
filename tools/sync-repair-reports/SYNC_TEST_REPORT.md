# Synchronization test report

## Actual results
| Command | Result | Coverage |
|---|---|---|
| `npm test` | PASS | Smoke + migration contract; 168 classic scripts parse |
| `node --check` on extracted module | PASS | Module syntax |
| `node tests/sync-regression.js` | PASS (19 checks) | Pure logic/static concurrency, duplicate IDs, same-field conflicts, stale edit rejection, direct-write wiring |
| `node tests/financial-regression.js` | PASS | Synthetic exact ledger, serialization invariance, scoped deletion |
| `node tests/rolling-animation.js` | PASS | Pure animation tests |
| `node tests/direct-transaction-mock.js` | PASS | Actual transaction body against synthetic atomic map; deletion, same ID elsewhere, unauthorized/cancelled/changed/divergent target rollback |
| `npm run test:ui` | BLOCKED | `playwright-core` not installed |
| `node tests/two-device-sync.cjs` | BLOCKED | `playwright-core` not installed |
| Firebase emulator / `npm run test:rules` | NOT RUN | Firebase CLI missing; offline dependency lookup returned ENOTCACHED; no emulator JAR/SDK bundle available |
| Protected SHA-256 check | PASS | All nine listed files unchanged |

## Persistence coverage matrix
| Module | Evidence | Status |
|---|---|---|
| Projects, BOQ, purchases, manpower, manpower approvals, expenses, canvassing, forwarded, vouchers, paid, deliveries, heavy equipment, conversions, purchase requests, saved RFQs, warranties, SOP, compliance documents | Existing `projectDocumentCollections` routes to normalized record transaction; pure tests exercise record planning and representative amounts | NOT VERIFIED end-to-end |
| Expenses permanent deletion | Actual transaction body mock covers four rollback failures, success and unrelated same-ID project | MOCK PASS; real server/permission/browser tests blocked |
| Users, roles, logs, companies, suppliers, categories, messages, general expenses, workers and other shared fields | SharedData path planner, user/log mirrors; no individual browser action tests | NOT VERIFIED |
| Planner | Direct tracked SDK writes, existing independent collection | NOT VERIFIED |
| Authentication, authorization, backup, RTDB presence and settings | Existing config/rules unchanged; no production accesses | NOT VERIFIED |

Required before release: real emulator with two accounts, mixed old/new clients, duplicate tabs, offline-before and mid-write, auth expiry, permission failures, quota/corrupt storage, order/metadata snapshots, all forms/actions, actual database assertions, all delete requests and dependent records, stale clients, UI focus/scroll and actual financial reconciliation. No test claimed to pass unless executed. Mock is not evidence of Firebase rules enforcement.
