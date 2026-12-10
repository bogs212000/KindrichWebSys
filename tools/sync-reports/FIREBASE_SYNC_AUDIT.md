# Firebase synchronization audit — local repair candidate

Scope: uploaded `kindrich_web(4).zip`, current working tree including its existing uncommitted changes. The supplied archive was on `main`, not a separate UI branch. Source-only investigation, no production data or credential access. The application is a large single HTML document with classic-script overrides and one Firebase 10.14.1 module. Line numbers below refer to the original uploaded HTML, not the changed file.

| Evidence in original index.html | Observed problem | Impact |
|---|---|---|
| 505 `save()` | Calls async persistence without awaiting it; renders success immediately. | Every action using common save; false confirmation. |
| 522–523 `Storage.prototype.setItem` | Silently suppresses writes to `kindrich_project_workspace_v2`; save code assumes the write occurred. | Refresh/restart may lose unsaved state. |
| 956–962 `persistOfflineWorkspace`, `persistLocalWorkspaceCache` | Advances fingerprint before transaction completes; resolves on errors; global `workspace` pending key has no owner. | Durable queue may not exist; unsafe account replay. |
| 1070–1158 `saveWorkspaceToFirebase`, `persistFirebaseWorkspaceNow`, `flushWorkspaceSave`, `resumeOfflineWorkspaceSave` | Debounced full workspace; broad optimistic fields; return early if in-flight; catches write failures without propagating; resumes old whole-workspace payload. | Concurrent overwrites, false ack, stale cache resurrection; partial financial operations. |
| 1099–1136 | Separate Promise.all and sequential shared-field writes; resets fingerprints on partial/optimistic reads; global pending removal. | No atomicity across related records; partial commits. |
| 749–778, 40–116, 5575–5597 | Direct legacy purchase/approval array transactions plus two outbox bindings plus normalized project writes. | Competing representations, duplicates/reappearance, replay by account ID fallback. |
| 1018–1053 `saveProjectDocuments` | Full record merge using fingerprint comparison across all project records; does not handle field conflicts. | Stale field overwrite; non-atomic project and record writes. |
| 1169–1213 `mergeProjectDocuments` | Merges shared legacy arrays, project arrays and normalized records. Normalized document wins matching record; stale normalized records can reappear. | Inconsistent values where representations diverge. |
| 1224–1315 | Automatic migration and daily cache reconciliation can backfill cached records; manual sync forces workspace upload. | Deleted/stale records can be restored; unapproved repair. |
| 1317–1364 `applyWorkspaceSnapshot` | Full optimistic workspace fields replace server fields; primes fingerprints before operation ack; calls migration automatically. | Remote unrelated additions hidden; stale state and write-back. |
| 1367–1449 `startFirestoreListeners` | Global boolean only; no account teardown; collectionGroup records listener not clearly authorized under actual rules; cached/pending snapshots can drive state. | Stale session data, missing records, false realtime status. |
| 809–818, 2155 | Per-child success and snapshot-driven green status; in-memory write queue lacks owner capture. | Misleading overall sync status; session change risk. |
| 2822, 4682, 4788, 5175, 5199 | Special batch, canvass, saved RFQ, warranty save paths use different timing and/or immediate notifications. | Inconsistent confirmations. |

These are confirmed code defects, not verified causes of any particular missing production record. Reproduction logic is covered in `tests/sync-regression.js`; real two-client reproduction requires the isolated emulator. Existing users and rules were not accessed or modified.

## Storage and runtime ownership
- Firebase: `sharedData/{field}.value`, `projects/{projectId}`, `projects/{projectId}/records/{type}__{id}`, mirrors `users/{id}`, `logs/{id}`, and `plannerEvents/{id}`. `authorizedUsers` and RTDB presence are separate. `workspaces/main` is denied by the supplied rules. RTDB summary is not a reliable financial source; original totals already use local derived data.
- Runtime save wrappers include manpower normalization, company attribution, cash splits, duplicate-ID filtering and creator attribution. Retained common UI path; replaced its actual persistence call. Legacy full-workspace helpers remain in source for compatibility/reference, but the automatic invocation/replay sites were removed.
- Existing Firebase security rules permit authenticated (including anonymous) reads of shared financial data and broad approved-user writes without company-specific filtering. RTDB presence reads are public and writes are not scoped to the path UID. Client controls are not a security boundary. Rule changes are outside approval; this is a release blocker for a genuinely tenant-isolated production deployment.
- Sequential voucher/purchase numbers remain a race risk (UUID identity does not guarantee unique display numbers). A production-safe allocation strategy requires separate design approval and integration tests.
