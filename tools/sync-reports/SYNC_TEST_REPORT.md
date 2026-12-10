# Synchronization test report — December 10, 2026

## Executed
| Command | Result | Scope |
|---|---|---|
| `node tests/sync-regression.js` | PASS, 17 checks | Pure JS merge/diff/retry logic, syntax of inline classic scripts, static ack/queue/emulator wiring |
| `npm test` | PASS | Existing smoke (167 classic script blocks parsed, two obsolete sync assertions updated), normalized migration contract |
| `node --check` on extracted inline Firebase module | PASS | Syntax only |
| `node tests/rolling-animation.js` | FAIL | `ReferenceError: totals is not defined`; same failure reproduced in untouched uploaded HTML and test |
| `npm_config_offline=true npm run test:rules` | BLOCKED | `ENOTCACHED`: Firebase CLI 13.35.1 not locally cached; no emulator started. Existing test config uses migration draft, not production-equivalent rules. |
| `sha256sum -c` protected manifest | PASS | All 8 protected files identical to upload |

No emulator database state, real authenticated account, browser automation, or production database tested. `npm run test:ui` not run: Playwright package/browser integration not configured and no emulator. Do not interpret syntax/pure logic checks as end-to-end acceptance.

## Persistence coverage matrix
| Module / actions | Candidate path | Verification status |
|---|---|---|
| Projects/details/budget/retention/tax | project metadata transaction | pure merge only; UI/emulator not run |
| BOQ/items | normalized record transaction | pure merge only |
| Canvass/approval/PO/RFQ/purchase requests | grouped transaction; canvass explicit ack | pure merge only; approval workflows not run |
| Purchased materials / batch / expenses | grouped record transactions | pure tests: concurrent additions, field conflicts, retry, totals; not emulator |
| Manpower / approvals | grouped record transactions | not exercised via UI |
| Vouchering, forwarded, payed, collections, billing, delivery | grouped record transactions | multi-module plan tested, individual flows not run |
| SOP, heavy equipment, conversions/cashout | grouped record transactions | not exercised via UI |
| Warranties / saved RFQs / compliance docs | record transaction; immediate warranty/RFQ toast removed | not exercised via UI |
| Suppliers / generated expenses / inventory / messages / categories / configuration / companies / roles | shared-field keyed or scalar transaction | scalar conflict tested; each UI action unverified |
| Deletion requests / approval / soft deletion | grouped transaction; stale missing edit rejected | pure delete/conflict tests; UI/emulator unverified |
| Planner add/edit/delete | direct guarded awaited writes | no durable custom queue, unverified |
| User enrollment / permissions / activity log | separate Auth and direct writes, user/log mirrors | unverified; partial operation risk |
| Backup/restore/reconciliation | download retained, restore disabled, automatic replay disabled | static inspection only |

## Required before approval
Run isolated actual-rule emulator with synthetic approved and anonymous accounts, two browser contexts and two tabs. Exercise all 30 requested scenarios including page refresh, browser restart, offline before/during writes, queue persistence and quota faults, corrupted legacy caches, auth expiration and account switches, concurrent unrelated/same-field edits, duplicate clicks and sequence allocation, delayed snapshots, permission denied, project/company switches, authorized deletion, partial financial operations, mixed-version clients and financial totals. Inspect emulator documents and compare normalized/legacy copies after every action. Verify no success toast before acknowledgement and no production network traffic. The supplied synthetic emulator config is `tests/firebase.sync-emulator.json`; it uses actual unchanged rule files. Existing `tests/rules-http-smoke.js` tests draft rules; add production-equivalent authorization coverage separately.

The full 30-scenario and every-module acceptance matrix is NOT complete. Release status: **NO-GO** until integration evidence and remaining issues are addressed.
