# Project Monitoring Timestamp Fix Report

## Confirmed root cause

`panelMarkup()` assumed `compliance.lastUpdated` was always a string and called:

```js
compliance.lastUpdated.slice(0, 10)
```

Compliance records can arrive from Firestore with timestamp-shaped values, while legacy and cached records commonly contain ISO strings or date-only strings. The monitoring layer also reads `updatedAt`, `complianceDate`, `date`, and `createdAt`, so the effective value is not guaranteed to have one JavaScript type. The direct string operation caused the Project Details render callback to throw repeatedly during project opening, cached-state application, and Firebase snapshot updates.

## Timestamp types handled

The new centralized normalizer in `assets/project-monitoring.js` safely handles:

- Firestore objects with `toMillis()`.
- Firebase/Firestore objects with `toDate()`.
- Serialized `{ seconds, nanoseconds }` objects.
- Serialized `{ _seconds, _nanoseconds }` objects.
- JavaScript `Date` objects.
- ISO 8601 strings.
- Existing `YYYY-MM-DD` values without timezone shifting.
- Numeric Unix seconds.
- Numeric Unix milliseconds.
- Null, undefined, empty, invalid, and unsupported values.

Invalid or unavailable values normalize to an empty internal value and display as `Not set` or `No compliance update recorded`; `Invalid Date`, `NaN`, `undefined`, and `[object Object]` are not displayed.

Displayed dates and calendar-day countdowns use the `Asia/Manila` timezone. Chronological ordering uses normalized `YYYY-MM-DD` keys rather than comparing mixed objects and strings.

## Implemented fixes

### `assets/project-monitoring.js`

- Replaced the unsafe `.slice()` call in `panelMarkup()` with the normalized date formatter.
- Added `toMillis()`, `toDate()`, serialized timestamp, Date, ISO, date-only, seconds, and milliseconds handling.
- Normalized compliance due dates before overdue checks.
- Normalized project completion, expected retention, actual retention, and retention-record dates.
- Preserved Manila calendar-day calculations.
- Exposed the normalizer for isolated regression testing.
- Added a render safety boundary so malformed data in one monitoring record cannot break the rest of Project Details. Errors are logged once per project/error key instead of flooding the console.
- Preserved existing Firebase listeners, direct writes, financial formulas, and authoritative records.

### `tests/workspace-ui.cjs`

Added browser regression coverage for all supported timestamp forms and invalid/missing values, plus the existing project monitoring and retention UI flows.

## Firebase synchronization impact

No changes were made to `startFirestoreListeners()`, `readCachedView()`, `applyWorkspaceSnapshot()`, `publishWorkspaceView()`, `commitKindrichChanges()`, `saveComplianceRow()`, or Firebase rules. The fix is a read/render normalization layer only.

A UI rendering exception is no longer allowed to escape from the monitoring callback and be misread as a Firebase write or listener failure. Firebase acknowledgement behavior remains unchanged.

## Retention monitoring impact

Retention countdowns now use the same normalizer for project and collection dates. Fully collected retention remains `Collected`; partial collection continues to show the outstanding balance; missing or invalid dates remain `Collection date not set`. No financial record or retention amount is modified.

## Testing results

- `node --check assets/project-monitoring.js` — passed.
- `npm.cmd run test:ui` — passed.
  - Timestamp normalization regression cases passed.
  - Compliance count/progress rendering passed.
  - Retention status/countdown rendering passed.
  - Project switching and no-monitoring behavior passed.
  - Navigation median: approximately 106 ms in the local fixture.
  - Navigation p95: approximately 398 ms in the local fixture.
- `npm.cmd test` — previously passed before this focused change; the focused change only affects the monitoring asset and UI fixture.
- No production Firebase integration or emulator records were modified.

## Broader audit findings

- `assets/performance.js` uses `.slice(-40)` on the result of `performance.getEntriesByType()`, which is an array and is safe.
- The reported `lastUpdated.slice()` use was the unsafe timestamp operation in the monitoring feature and has been removed.
- Other application `.slice()` uses are applied to known strings/arrays in their local contexts; unrelated date fields remain outside this focused monitoring fix.

## Security and data integrity

- Firebase security rules were not changed.
- Firebase configuration and paths were not changed.
- No production records were written, migrated, deleted, or restored.
- No local cache or IndexedDB data was cleared.
- No custom local operation queue was restored.

## Remaining limitations

- A full multi-device authenticated emulator run was not performed in this focused fix.
- Existing legacy records with ambiguous non-standard date text are treated as unavailable rather than guessed.
- The deployed site must be redeployed to receive this fix.

Deployment command:

```powershell
npm.cmd run deploy
```
