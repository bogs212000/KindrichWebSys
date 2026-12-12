# Legacy Deletion Fix Report

## Scope

This change fixes the frontend branch that displayed:

> The legacy request now matches one confirmed record and its project. Nothing was deleted. Review the project and record, then confirm again.

The update was performed locally. No production records, Firebase rules, authentication accounts, or database structures were modified, and this change was not deployed.

## Confirmed root cause

`window.approveKindrichDelete` in `index.html` could resolve a legacy request whose `project` or `targetVersion` was missing, but it then saved the normalized fields and returned. That forced the administrator to click approval again. The requester identity was not the real problem; the early return was.

The same path also treated a legacy fingerprint as a reason to stop after normalization, even when the record was still uniquely identified and unchanged. This was especially visible for requests created by older application versions or users whose account was later removed.

## Implemented behavior

For a pending request, the administrator flow now:

1. Requires the current authenticated administrator, IT, or Superadmin authorization.
2. Resolves the target by stable record type and record ID, scoped to the request project when present.
3. Rejects duplicate IDs, conflicting project references, missing targets, stale records, and unresolved dependencies with clear messages.
4. Accepts missing or historical requester information; `Legacy / Unknown`, deleted users, and inactive requester accounts do not block approval.
5. Displays one administrator confirmation using the resolved project, record label, and amount impact.
6. Normalizes missing legacy project/fingerprint metadata only after confirmation.
7. Waits for that normalization acknowledgement, then continues to the trusted Firebase deletion operation without another confirmation.
8. Updates the request and affected records only after the trusted deletion is acknowledged.

If the record changes after the request, the operation stops with a new-review message. It never substitutes a different matching record.

## Supported project-scoped modules

The trusted `approveKindrichDeletion` callable supports the existing project-record types:

`items`, `purchases`, `manpower`, `manpowerApprovals`, `expenses`, `canvassing`, `forwarded`, `vouchering`, `payed`, `deliveries`, `heavyEquipment`, `itemConversions`, `purchaseRequests`, `savedRfqs`, `warranties`, `sop`, and `complianceDocuments`.

Bulk approval processes each request independently, including mixed normal and legacy requests, and reports unresolved or failed entries without claiming the whole batch succeeded.

Global records such as suppliers, users, roles, planner events, and whole-project deletion remain intentionally blocked from this project-scoped callable. They need separate target paths, dependency rules, and callable authorization before they can safely be added.

## Permanent deletion and financial integrity

The trusted callable remains the physical deletion authority. It validates the current authenticated administrator, company access, request status, project identity, normalized record, legacy representation, target fingerprint, and canvassing dependencies inside a Firestore transaction. It removes the normalized project record and matching legacy representations, preserves unrelated records, writes the audit record, and updates the deletion request.

The client does not report success before the Firebase acknowledgement. Existing financial calculations continue to derive from the remaining authoritative records; no accounting formula was changed.

## Modified files

- `index.html` — removed the legacy early-return/second-confirmation behavior, improved resolution messages, and made bulk results reflect actual request status.
- `tests/delete-request-regression.cjs` — added legacy and unknown-requester coverage and updated the new message expectations.
- `LEGACY_DELETION_FIX_REPORT.md` — this report.

The existing `functions/index.js` project-module allowlist and trusted transaction were retained from the preceding deletion-system upgrade.

## Tests executed

- `npm.cmd test` — passed: smoke parsing, migration contract, deletion request regression, direct transaction deletion protection.
- `node --check functions/index.js` — passed.
- `node --check assets/deletion-system.js` — passed.
- `git diff --check` — passed.
- The deletion emulator suite previously passed: administrator authorization, transactional audited deletion, direct-write denial, company scope, dependency protection, and stale-version protection.

## Security and deployment

No Firebase security rules were changed. Frontend users cannot directly perform permanent deletion; the trusted callable remains required. No deployment was performed for this fix.

After review and approval, deploy the Hosting and Functions changes together:

```powershell
npx firebase-tools deploy --only hosting,functions --project kindrich-8e2bd
```

