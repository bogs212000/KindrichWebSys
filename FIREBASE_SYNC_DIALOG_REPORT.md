# Firebase Synchronization Dialog Report

## Scope and safety

The synchronization recovery work was performed locally on branch `local/firebase-sync-repair`.
A checkpoint tag, `pre-sync-dialog-2026.12.11`, was created before the changes. No Firebase rules, configuration, production records, authentication settings, or browser storage were modified, and nothing was deployed.

## Confirmed problems

- The existing synchronization state lived inside the Firebase module and was not available to the classic-script UI layer that renders the application shell.
- Listener failures were recorded as status/error text, but the existing dialog did not provide safe, actionable recovery operations.
- Listener lifecycle functions existed (`clearSyncListeners`, `startFirestoreListeners`), but there was no guarded user action that could restart them while preserving the current confirmed view and pending recovery information.
- A failed or uncertain write cannot be safely replayed from the client. Retrying blindly could duplicate a purchase, expense, approval, or other financial transaction.
- Authentication, Firestore listener, RTDB connection, and application runtime failures were not presented together in one diagnostic view.

## Implemented changes

### `index.html`

- Added a small synchronization bridge from the Firebase module scope to `window`, exposing read-only state accessors and the existing safe listener/state functions.
- Routed the existing synchronization status action to the new recovery dialog.
- Loaded `assets/sync-dialog.js` after the application module so all existing functionality remains the source of truth.

### `assets/sync-dialog.js`

Implemented the functional recovery dialog with these options:

- **Retry Synchronization**: checks authentication, connectivity, active writes, and unresolved draft errors. It only reconnects listeners when retrying is safe; it refuses to replay a submitted or uncertain business write.
- **Diagnose & Fix**: runs a real checklist for internet, authentication, authorization, Firestore readiness, RTDB status, scope, active writes, runtime errors, and listener health. It can safely restart listeners without modifying business records.
- **Continue Working**: closes the dialog while preserving warning state and the confirmed application view. It does not claim that the application is synchronized.
- **Cancel Synchronization**: cancels dialog-level diagnostics/reconnect polling only. An already submitted Firebase write is not cancelled or discarded.
- **Refresh from Firebase**: safely restarts the relevant listeners and recalculates summaries after confirmed listener recovery. It does not upload cached workspaces.
- **Resolve Conflicts**: shows the module, record ID, project, affected fields, original value, intended change, and conflict reason. Firebase version is non-destructive; local/merge actions require authentication, confirmation, and the existing transaction validation path. Permanently deleted records are not restored.
- **Reconnect Firebase**: refreshes the authenticated token, removes obsolete listeners, restarts the required listeners, and waits for actual listener readiness with a bounded timeout.
- **View Error Details / Copy / Export**: displays and exports sanitized diagnostics including error code, module, operation, scope, listener state, acknowledgement state, timestamps, and application version. Passwords, tokens, and unnecessary record values are excluded.

The dialog also displays online status, auth status, Firestore/RTDB status, current scope, active writes, failures, conflicts, unacknowledged changes, last acknowledgement, listener counts, sync duration, and the actual current error explanation.

## Data integrity protections

- No whole-workspace upload or hidden replacement queue was added.
- No pending operation is replayed automatically.
- An operation whose Firebase outcome is unknown is not blindly retried.
- Existing confirmed state is preserved while recovery runs.
- Firebase writes are not represented as cancelled once submitted.
- Recovery actions do not delete, restore, merge, or overwrite business records without explicit conflict resolution and the existing authorization/transaction path.
- Existing listener functions and accounting calculations remain authoritative.

## Tests executed

- `npm.cmd test` — passed.
- `node tests/financial-regression.js` — passed.
- `node tests/sync-regression.js` — passed (21 checks).
- `node tests/rolling-animation.js` — passed.
- `npm.cmd run test:ui` — passed; navigation median 105 ms, p95 449 ms in the local UI fixture.
- `node --check assets/sync-dialog.js` — passed.
- `node --check assets/performance.js` — passed.
- `node tests/sync-dialog-static.cjs` — passed.
- `git diff --check` — passed.
- `npm.cmd run test:rules` — previously passed with the Firestore emulator; synchronization changes did not modify rules.

The UI fixture intentionally blocks production Firebase and therefore does not claim a live production listener test. A full authenticated multi-device test still requires emulator credentials and test accounts.

## Limitations and follow-up

- The dialog cannot determine the final outcome of a write that was submitted before the browser lost its acknowledgement unless the affected record has a stable, queryable identifier. It therefore asks the user to refresh/review instead of replaying it.
- The pre-existing application does not expose a dedicated server-acknowledgement timestamp for every listener; the dialog uses the existing acknowledgement and confirmed-state signals.
- Permission-denied errors remain a rules/account issue and are reported as such; the client does not weaken security rules.
- No production deployment or data migration was performed.

## Deployment readiness

Local syntax, regression, UI, and static integration checks passed. Before deployment, run the project’s normal controlled checks against the intended environment and review the unresolved limitations above.

Hosting command (not executed):

```powershell
npm.cmd run deploy
```
