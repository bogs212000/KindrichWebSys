# Project Compliance and Retention Monitoring Report

## Scope and production safety

Implemented locally on branch `local/firebase-sync-repair`. Existing Firebase collections, document IDs, rules, authentication, financial formulas, and synchronization architecture were preserved. No production records, Firebase rules, configuration, local storage, or IndexedDB data were modified. No deployment was performed.

## Existing structures reused

- Project records from `db.projects`, including `budget`, `retentionPercent`, `retentionAmount`, `retentionCollected`, `retentionDueDate`, completion/end dates, and project identifiers.
- Configured document templates from `db.complianceDocumentTemplates`.
- Project compliance records from `db.complianceDocuments` with existing `templateId`, `documentName`, `status`, `compliant`, `complianceDate`, `date`, `remarks`, attachments, and audit fields.
- Existing `linked()` project scoping and `projectRetentionAmount()` financial helper.
- Existing project-detail rendering and Firebase workspace application path.
- Optional existing retention collection records when present (`db.retentionCollections` or `db.retentionRecords`) without creating a new collection or transaction.

No separate compliance or retention data store was introduced.

## Implemented features

### Document Compliance

Every Project Details page now includes a stable **Document Compliance** monitor showing:

- Required, complied, pending, and progress indicators.
- Compliance percentage and progress bar.
- Fully Complied, Partially Complied, Not Yet Complied, or Not Configured status.
- Individual document status icons for complied, pending, for review, overdue, and not applicable.
- Compliance date, remarks, and attachment availability when present.
- Last updated information.
- Expandable checklist and a button to open the existing Documents Compliance tab.

The monitor is displayed per project only when that project has retention information (retention amount, collection date, or collected amount) or at least one complied document. Projects with neither are kept compact and do not receive an empty monitoring block.

Configured templates are merged with project records by `templateId` or document name. Unmatched configured documents remain pending. Additional project-specific records remain visible. Documents marked Not Applicable are excluded from required/compliance percentage calculations.

Formula:

`Complied Required Documents / Applicable Required Documents × 100`

### Retention Collection

Every Project Details page now includes a **Retention Collection** monitor showing:

- Contract amount.
- Total retention.
- Collected retention.
- Outstanding retention.
- Project completion date.
- Expected and actual collection dates.
- Collection progress.
- Manila-calendar countdown.
- Status badges: Scheduled, Upcoming, Approaching, Due Soon, Due Today, Overdue, Partially Collected, Collected, Collection Date Not Set, or Not Applicable.
- Explicit retention-release document readiness when existing records mark documents as retention-related.

The retention amount uses the existing project formula. Collection state uses explicit project collection amounts/flags first and optional existing retention collection records when available. No retention transaction is created, duplicated, or automatically marked collected.

Countdown dates are compared as civil calendar dates in `Asia/Manila`, not elapsed milliseconds. The monitor refreshes on project open, Firebase workspace application, focus, tab visibility return, and a lightweight minute timer. It performs no periodic Firebase writes.

## Realtime behavior and performance

`assets/project-monitoring.js` updates the monitor after existing Firebase state application and existing project-detail rendering. It does not add a Firestore listener or download data. It preserves the existing listener lifecycle and updates only the monitoring panel when its effective data key changes. Checklist expansion state is preserved during data refresh.

The existing Firebase source remains authoritative. Unconfirmed local data is not uploaded by this feature, and existing save acknowledgement behavior is unchanged.

## Modified files

- `assets/project-monitoring.js` — monitoring calculations, conditional UI, countdown logic, legacy-overlay cleanup, and realtime-safe refresh binding.
- `index.html` — loads the monitoring module after the existing application and synchronization modules.
- `tests/workspace-ui.cjs` — adds isolated synthetic compliance and retention UI coverage.

## Financial integrity verification

- Retention is display-only in this feature.
- Existing `projectRetentionAmount()` is reused.
- Outstanding retention is clamped to `total - collected` and cannot become negative.
- Fully collected retention no longer displays an active countdown.
- Partial collection continues to show the outstanding balance and collection date status.
- No project budget, cost, remaining budget, profit, billing, or collection records are mutated.
- Deleted compliance and retention records are excluded where the existing record has `deleted: true`.

## Tests executed

- `npm.cmd test` — passed; smoke parser, migration contract, deletion request regression, and transaction mock.
- `node tests/financial-regression.js` — passed.
- `node tests/sync-regression.js` — passed, 21 checks.
- `node tests/rolling-animation.js` — passed.
- `npm.cmd run test:ui` — passed with synthetic data, including compliance counts, retention status, checklist expansion, no-monitoring behavior for an unconfigured project, 12 modules, 17 project tabs, and responsive layout checks.
- `node --check assets/project-monitoring.js` — passed.
- `node tests/sync-dialog-static.cjs` — passed.
- `git diff --check` — passed.

The UI test measured navigation median at approximately 100 ms and p95 at approximately 430 ms in the local fixture. These are local fixture measurements, not production-network measurements.

## Firebase rules verification

No rules were changed. The Firestore emulator rules test was attempted but could not start because local port 8090 was already occupied by an existing Java process. No process was terminated. This limitation is recorded rather than presenting the rules test as passed.

## Remaining limitations

- The existing schema exposes a project-level `retentionDueDate`; this feature uses it as the authoritative expected collection date. It does not invent a holding period from completion date.
- If a project has no configured expected collection date, the UI correctly reports Collection Date Not Set.
- Retention-specific compliance readiness is shown only when existing records explicitly identify a document as retention-required; the feature does not infer that all documents block release.
- A full authenticated multi-device Firebase emulator test requires configured emulator test accounts and was not claimed here.

## Deployment

Not deployed. After reviewing the changes and completing any environment-specific verification, use:

```powershell
npm.cmd run deploy
```
