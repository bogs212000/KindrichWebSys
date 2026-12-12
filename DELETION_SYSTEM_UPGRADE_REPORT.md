# Deletion System Upgrade Report

## Scope and safety

Implemented locally from the protected checkpoint `pre-deletion-system-upgrade-2026-12-12`. No production Firebase records, rules, configuration, or employee accounts were modified, and no deployment was performed.

## Confirmed root causes

- Permanent deletion was allowlisted for only `expenses` and `canvassing`, so valid requests from Manpower and most project tabs were rejected by both the browser and the trusted callable.
- The approval UI had no reliable multi-request path; bulk approval could reach a frontend-only unsupported branch.
- Existing specialized tables used separate selection controls, while a generic selection layer could add duplicate controls and duplicate submissions.
- Deletion requests were stored in the shared request array. The client prevented ordinary duplicates, but the existing schema/security rules do not provide an atomic unique index for `(company, project, type, recordId)`.
- Some legacy request rows did not contain a verified project or target fingerprint. The approval path correctly refused to delete those rows until the target was resolved.

## Implemented changes

### Trusted approval service

`functions/index.js` now authorizes and physically deletes these project-scoped record types through the existing `approveKindrichDeletion` callable:

`items`, `purchases`, `manpower`, `manpowerApprovals`, `expenses`, `canvassing`, `forwarded`, `vouchering`, `payed`, `deliveries`, `heavyEquipment`, `itemConversions`, `purchaseRequests`, `savedRfqs`, `warranties`, `sop`, and `complianceDocuments`.

The existing transaction still verifies the authenticated Firebase account, active authorization mapping, administrator role, company scope, current request state, project identity, normalized record, legacy record, target fingerprint, and canvassing dependencies before deleting. It removes the normalized record, matching project legacy row, and matching shared legacy row where present, then records the approved request and audit log in the same transaction.

### Request and bulk-request UX

`assets/deletion-system.js` adds a centralized request layer that:

- requires a deletion reason;
- prevents requests for records with an existing pending request;
- disables the submit control while saving;
- waits for the existing Firebase acknowledgement through `save()`;
- restores the button and local request state when the write fails;
- supports selected-record bulk requests with a count and total amount;
- avoids adding generic selection controls to the existing Items, Purchases, and Manpower bulk workflows;
- adds administrator selection, approve-selected, reject-selected, clear-selection, and visible progress/action states on the Confirmation page;
- preserves the original record until trusted approval is acknowledged.

The existing authoritative callable remains the only physical deletion path for supported project records.

### Request preparation and approval

`index.html` now calculates deletion fingerprints using the requested record type instead of always treating records as expenses. Bulk administrator approval processes each request separately so a dependency conflict, stale record, permission failure, or already-processed request is reported without deleting unrelated records.

## Supported modules and limitations

Project-scoped records listed above are supported. Canvassing records remain dependency-protected when purchase requests or vouchers refer to them.

Global/non-project data is intentionally not routed through the project deletion callable yet:

- suppliers;
- users and roles;
- projects themselves;
- planner events (currently their own Firestore collection);
- other global configuration data.

These records require a separate authoritative target model and, for projects, a deliberate cascade/dependency policy. They are not silently deleted or hidden. The UI leaves them pending or reports that permanent deletion is unsupported. This is safer than deleting a global record through a project-scoped transaction or allowing stale cached data to recreate it.

Duplicate prevention is currently client-side plus approval-time transaction validation. Full database-level uniqueness for pending requests requires either a new per-target request document/index or a security-rule-compatible schema change. No production schema or rules were changed in this task; that limitation should be addressed in a separately approved migration.

## Financial integrity

The callable validates target identity and dependencies before deletion and removes only the requested stable record ID. Unrelated records are preserved. Existing calculations continue to derive from the remaining records; deleted records are removed from the synchronized application view after server acknowledgement. No financial formula was changed.

## Security verification

The following protected Firebase files were unchanged during this work:

- `firestore.rules`: `C488D2162C8BE37B433B6ED0E45021BF0A203CE7037B7F121D5348B240574F86`
- `database.rules.json`: `9939216E8F365F076642B4C9DA3D585A18C6962ECE0515DD1B9D148311D318AC`
- `firebase.json`: `E54B3B70D0C2338F9AB191263B04E5675BB96D497362007801AA360EF6C0A104`

The callable enforces authorization server-side. The existing client direct-delete functions for global planner/project/user data were not converted into project-record deletion because doing so safely needs a separately approved callable and rules design.

## Tests executed

- `npm.cmd test` — passed (smoke, migration contract, deletion request regression, direct transaction mock).
- `npm.cmd run test:ui` — passed; navigation test completed with the existing UI suite.
- `npm.cmd run test:rules` — previously passed before this change; rules were not modified.
- `npm.cmd run test:deletion-emulator` — passed. Emulator verified administrator authorization, transactional audited deletion, direct-write denial, company scope, dependency protection, and stale-version protection.
- `node --check functions/index.js` — passed.
- `node --check assets/deletion-system.js` — passed.
- `git diff --check` — passed.

## Remaining risks

1. Pending-request uniqueness is not an atomic database constraint in the existing array-based request document.
2. Global collections and planner/project deletion need separate callable endpoints and explicit security-rule approval.
3. Bulk approval is bounded sequential processing rather than one cross-record transaction, so the UI reports partial results instead of pretending the whole batch is atomic.
4. Existing legacy requests without a project or target fingerprint remain review-only until an administrator resolves their target.

## Deployment readiness

The safe next step is review and, if approved, deploy the Hosting and Functions changes together. No deployment was performed automatically.

Hosting command after review:

```powershell
npx firebase-tools deploy --only hosting,functions --project kindrich-8e2bd
```
