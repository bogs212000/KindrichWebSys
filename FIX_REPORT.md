# Kindrich Management System Fix Report

Date: 2026-12-11

## Summary

The project-opening regression for legacy numeric IDs is fixed, with project
navigation still constrained by the selected company and the user's Projects
navigation permission. Firebase listener status now gives a useful explanation
for common permission, authentication, and connectivity failures.

This is a focused repair, not a complete audit or production-readiness
certification. The synchronization implementation still has global readiness
coupling, and important live Firebase scenarios remain untested. The Hosting
release described below predates the current trusted deletion changes and
should not be represented as a complete or certified production fix.

## Confirmed Root Causes

1. **Legacy project IDs did not match their rendered IDs.** Project buttons
   serialize IDs into HTML data attributes (strings), while `project()` used
   strict equality against the stored ID. A numeric legacy ID therefore
   resolved as missing and `detail()` returned to the Projects view. Project
   lookup and remote-removal detection now compare non-null IDs as strings.
2. **Project route entry did not validate the requested project.** The handler
   directly changed route state. A shared route handler now verifies the
   Projects permission and that the project belongs to the currently selected
   company before opening it.
3. **Listener failures were reported generically.** `syncStatus()` displayed
   “Listener error” even though `syncError` held the underlying Firebase error
   code. The status now explains common permission, authentication, and
   connectivity failures and retains an actionable fallback.
4. **Legacy login could falsely signal Firebase readiness.** A submit handler
   set `firebaseWorkspaceReady` when an app-only username/password matched,
   without a Firebase Auth identity or confirmed server snapshot. That shortcut
   has been removed; app login no longer impersonates Firebase readiness.
5. **Listener errors affect the whole workspace.** A listener failure sets the
   global `syncError`; `publishWorkspaceView()` stops publishing and
   `commitKindrichChanges()` rejects writes while it is set. This can let an
   unrelated project listener block the workspace. It is confirmed in source
   and is **not fixed** here because relaxing it safely requires per-scope
   readiness and write-baseline handling.
6. **App-only accounts are not Firebase write identities.** `syncIdentity()`
   requires a non-anonymous Firebase Auth UID that matches the existing user's
   `authUid`. App username/password validation alone cannot authorize a
   Firestore write. The legacy readiness shortcut has been removed.
7. **The current admin enrollment path uses a stored legacy password.** The
   Configuration authentication action reads `user.password` and passes it to
   Firebase enrollment. This conflicts with the safe migration instructions in
   `SECURITY_MIGRATION.md`; it needs a user-controlled enrollment/reset flow
   before production use. It was not changed in this focused repair.
8. **Legacy deletion requests can lack verified target metadata.** Only newly
   created expense requests received a project and target fingerprint, and
   the approval UI rejected requests missing either field with a combined,
   misleading message. The approval flow now resolves only a unique confirmed
   expense (including `projectId`-only records), saves its project and
   fingerprint without deleting it, and requires a separate second
   confirmation. The final local removal also matches `projectId`. Duplicate
   IDs, conflicting project references, missing projects, and unsupported
   record types remain blocked.
9. **Firebase admin enrollment checks app role before Firebase authorization.**
   The authorization write is governed by the currently signed-in Firebase
   UID's `authorizedUsers/{uid}` document, not only the app role. A preflight
   now checks that exact document before attempting to create or sign in the
   target Firebase account, preventing an avoidable partially completed
   enrollment and showing the UID/required fields when access is missing.
   The reported Auth `accounts:signUp` request returned 400, followed by a
   Firestore `Missing or insufficient permissions` error. The exact denied
   Firestore stage was not present in the report; stage-specific errors are
   now surfaced by the deployed app.
10. **Permanent deletion was client-authorized and limited to expenses.**
    The browser checked app roles and directly deleted Firestore documents and
    legacy array copies. Those role records were client-writable under the
    prior rules, so an IT role check was not a trusted security boundary.
    Canvassing was also excluded from the permanent-delete allowlist. A
    callable Function now verifies the authenticated UID-to-user link, app
    role, company access, exact request, record fingerprint, and canvassing
    dependencies in a Firestore transaction. It atomically deletes all
    verified copies, updates the request, and writes audit history. Client
    transactions reject physical deletions.

No live production listener failures or user records were inspected; their
specific originating document paths cannot be verified from local evidence.

## Modified Files

- `index.html`
  - Match legacy and normalized project IDs consistently.
  - Validate project navigation against the current company and Projects
    permission.
  - Compare project IDs consistently when handling remote removal.
  - Replace generic listener-error status text with categorized guidance.
  - Remove the legacy login hook that falsely marked Firebase data ready.
  - Preflight the signed-in Firebase administrator before enrolling a target;
    include the exact enrollment stage and authorization path in failures.
  - Safely repair unambiguous legacy expense requests without deleting on the
    repair click; require a second confirmation and match `projectId` correctly.
  - Route approved expense/canvassing deletion through the trusted callable
    Function and reconcile UI state only after its acknowledgement.
  - Stop normal client record updates from rewriting embedded legacy arrays;
    normalized record documents are authoritative for writes.
- `functions/index.js`
  - Authenticate and authorize permanent deletion; verify target identity,
    version, company access, and canvassing dependencies; atomically update
    normalized/legacy records, request status, and audit history.
- `functions/package.json`, `functions/package-lock.json`
  - Define the Node 22 callable runtime and lock runtime-compatible Firebase
    SDK dependencies.
- `firestore.rules`
  - Deny client physical deletes, freeze embedded project-record arrays, and
    protect app role/user authorization records from non-admin writes.
- `firebase.json`
  - Configure the Functions source/runtime and exclude backend source from
    Hosting static files.
- `.firebase.deletion-emulator.json`
  - Isolated Auth, Firestore, and Functions Emulator configuration using the
    active local rules and a demo project ID.
- `tests/deletion-emulator.cjs`
  - Exercise Admin/IT/Superadmin approval, identity and company checks,
    dependency/version conflicts, atomic audit updates, and client-write
    denial with synthetic Auth/Firestore records.
- `tests/workspace-ui.cjs`
  - Add a browser regression that opens a project with a numeric legacy ID.
- `tests/sync-regression.js`
  - Verify user-facing listener-error explanations.
- `tests/direct-transaction-mock.js`
  - Verify the client transaction cannot perform physical record deletion.
- `tests/delete-request-regression.cjs`
  - Verify legacy target repair requires a second confirm, and ambiguous or
    unsupported requests remain blocked.
- `package.json`
  - Include focused deletion and client-transaction regressions and expose the
    isolated deletion emulator suite.
- `tests/firestore-authz-smoke.cjs`
  - Verify admin authorization reads and creates/updates, with ordinary and
    unauthenticated writes denied.
- `.firebase.authz-emulator.json`
  - Isolated Auth/Firestore emulator ports and the repository rules file.
- `FIX_REPORT.md`
  - This report.

Other modified and untracked work already present in the worktree was preserved
and not treated as part of this focused change.

## Validation Results

- `npm test` — passed; smoke checks parsed 168 classic script blocks,
  migration contract checks passed, and deletion/client-transaction
  regressions passed.
- `node tests/sync-regression.js` — passed, 21 checks, including conflict,
  idempotency, listener-message, and no-false-readiness cases. This is
  pure/static regression coverage, not emulator integration.
- `node tests/financial-regression.js` — passed deterministic synthetic
  financial calculations, decimal handling, project scoping, retention, and
  deletion filtering.
- `node tests/direct-transaction-mock.js` — passed; browser-side Firestore
  transactions reject physical deletion.
- `npx firebase-tools@13.35.1 emulators:exec --config
  .firebase.authz-emulator.json --project demo-kindrich-sync "node
  tests/firestore-authz-smoke.cjs"` — passed. The emulator allowed an approved
  admin to read their authorization document and create/update a target
  authorization; it denied an unapproved user's verification and denied
  ordinary/unauthenticated authorization writes. Synthetic records only.
- `node tests/rolling-animation.js` — passed.
- `npm run test:ui` — passed; exercised 12 navigation modules, 17 project tabs,
  purchase entry, responsive layouts, and opening the numeric legacy project.
  The browser test uses synthetic local data and does not connect to Firebase.
- `npm run test:deletion-emulator` — passed against Auth, Firestore, and
  Functions emulators using project `demo-kindrich-sync` and synthetic data.
  Admin, IT, and Superadmin roles (without setting the Firebase `admin` flag)
  successfully deleted the intended records; unauthenticated/unauthorized
  roles, wrong-company access, direct client deletes, legacy-array deletion,
  role spoofing, dependent canvassing, and stale versions were denied. The
  emulator confirmed request status, normalized/legacy removal, and audit
  writes. One later rerun was blocked by a host Firestore emulator port
  collision; the successful run used the same Function implementation.
- `node --check functions/index.js` and
  `node --check tests/deletion-emulator.cjs` — passed.
- `npm run security:firestore-deploy-check` — passed.
- `npm run test:rules` — passed against the local Firestore Emulator. The
  configured emulator rules are `firestore.rules.migration-draft`; the smoke
  test checked unauthenticated denial for `workspaces/main`,
  `projects/example`, and `settings/expenseCategories`. It did not verify
  authenticated writes or all application paths.
- `node tests/two-device-sync.cjs` — not run. The Firebase JavaScript SDK
  package required by that harness is not installed in this worktree.
- `git diff --check` — reports existing trailing whitespace in the pre-existing
  `index.html` worktree diff. This unrelated whitespace was left
  untouched.

## Data, Firebase, and Financial Safety

- No production business record, Auth account, or permission document was read
  or written for this change. Production Functions and Firestore rules were
  deployed only after the isolated emulator checks; the live callable was
  probed without credentials and rejected the request with HTTP 401.
- The new rules intentionally deny client mutations to embedded legacy project
  record arrays. The updated client writes normalized records and the
  privileged Function handles permanent deletion. A browser tab still running
  the old deployed client can therefore see save failures for legacy-array
  edits after the rule change until it reloads. Coordinate that transition
  with affected employees; it may already be deployed while their tabs remain
  open.
- The project uses both legacy financial paths and the deterministic
  `KindrichFinance` summary path. Synthetic financial regression tests pass, but
  the legacy formulas and every summary before/after real Firebase loading were
  not exhaustively reconciled.
- The current global listener gate can block project access and all saves after
  an unrelated listener error. Listener-specific recovery and concurrent
  readiness behavior remain unresolved.
- Multiple-user/device writes, real Firebase acknowledgement, reconnect after a
  listener failure, upload/save persistence, and permanent deletion against the
  emulator were not end-to-end tested.
- Production `firestore.rules` are deployed, but have not been exhaustively
  verified against production business operations. Emulator results verify
  only the tested synthetic cases; they do not prove every old client version
  remains compatible.

## Unresolved Issues

- Decouple project access and authorized writes from unrelated project-listener
  failures without calculating summaries from incomplete records or using a
  stale baseline.
- Track listener failures by path, clear recovered failures safely, and verify
  reconnection and duplicate-subscription behavior in the emulator.
- Complete authenticated emulator coverage for project loading, saves,
  multi-device concurrency, disconnection/reconnection, permission denial,
  deletion, and refresh persistence.
- Audit all module actions, permissions, uploads, dialogs, and calculations
  against the complete deployed data model and rules.
- Verify production rules and company authorization separately, without
  changing them as part of this repair.
- The exact Firestore operation still needs to be identified from the latest
  app's stage-specific error on the next enrollment attempt. No Auth user or
  Authentication setting was changed.
- Permanent deletion is implemented for verified expenses and canvassing
  records. Other types and ambiguous, missing, conflicting, stale, or
  dependency-linked targets remain blocked for review.

## Checkpoint and Deployment Readiness

The repository's existing checkpoint verifier passed before editing:
9 files / 700347 bytes, backup
`C:\Users\garry\Desktop\kindrich_web_stage1_backup_20261019`. Existing uncommitted
work was preserved; no commit or stash was created.

**Production readiness: NOT ESTABLISHED.** The wider listener/readiness issues
and comprehensive module scenarios remain unresolved, although this focused
deletion change is deployed and verified.

Deployment completed to Firebase project `kindrich-8e2bd`:

- `approveKindrichDeletion` deployed as a Node.js 22 second-generation callable
  in `us-central1`.
- The active `firestore.rules` compiled and was released.
- `npm run deploy` deployed Hosting version `2026.12.11.7`.
- `https://kindrich-8e2bd.web.app/` returned HTTP 200 and contained version
  `2026.12.11.7`.
- The live callable endpoint returned HTTP 401 to an unauthenticated synthetic
  request, as intended.
- Firebase CLI reported that cleanup of Function build images was not
  completed. It warned of a possible small ongoing Artifact Registry cost;
  inspect/remove the orphan image through the linked Firebase/Google Cloud
  console if it remains.

The rules change blocks older clients from mutating legacy embedded project
record arrays. Employees with an already-open old tab should refresh before
editing/saving project records. No production business records were modified.
