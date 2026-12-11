# Firebase synchronization audit — local staging repair

**Scope:** root `kindrich_web/index.html` and loaded assets in the supplied ZIP. A nested older `kindrich_web/` copy was not selected; its source differs from the root. The outer repository was on `local/firebase-sync-repair` with uncommitted changes. Input checkpoint: `90d4e79` (local only). No production inspection or mutation occurred.

## Source-confirmed defects
| Location (function / original line approximately) | Evidence and consequence |
|---|---|
| `queuedFirestoreWrite`, `trackedWrite` (712–718) | In-memory FIFO waited for online, then retried up to eight times; a failing item could delay unrelated operations. |
| `commitKindrichChanges`, `drainSyncOps` (1105–1107) | Durable operations were written to IndexedDB, then Web Locks + queue drain; the first failed/conflicting operation stopped the entire loop. Baseline advanced before local persistence or cloud acknowledgement. Subsequent edits could depend on unconfirmed state. |
| `publishWorkspaceView`, `readCachedView` (1120–1195) | Overlaid historical operations onto confirmed records, including read-only offline views. Failed/conflicted operations could contaminate totals. |
| `startFirestoreListeners` (1197) | Ignored pending/cache events, then used default `docChanges()` to reject later snapshots. A metadata-only transition from pending to acknowledged could be missed. |
| `performDelete`, `confirmDeleteRequest`, `confirmBulkDeleteRequests`, `transactSyncOperation` (384, 385, 505, 1099) | Most deletions set a deleted flag; transaction explicitly rejected physical deletion of normalized rows. UI could label it permanent even when the original remained. |
| `cleanupDeleteRequests` (501) | Mutated live request array based on age, including pending and finalized entries, risking unreviewed removals on a later save. |
| `linked`, deleted filter wrapper (315, 5308) | Filtered by ID without consistently scoping project/type; same-ID records in different projects could disappear from totals. |
| `save`, generic form submission, purchase/canvass forms (428–429, 2580+, 4420+) | Common handlers closed forms before acknowledgement; `save` rendered optimistic data immediately; compliance handlers displayed immediate success. |
| duplicate-record save override (3274) | Silently discarded records with the same ID, including ambiguous cross-project duplicates. |
| purchase refresh (2670+) | Legacy parent-only reads could replace normalized rows if the branch executed; classic script also referenced module-private names, so refresh was not reliable. |
| `mergeProjectSources` | Parent legacy array supersedes shared project group; normalized rows override matching IDs. A divergent legacy representation is a **potential** source of omitted costs. Production data and ownership evidence needed before changing precedence. |

## Remaining investigation
Source inspection is not a complete audit of all 168 script blocks or actual user databases. The supplied security rules authorize broad writes for approved users; backend admin-only/company enforcement cannot be guaranteed. Independent Firestore listeners can produce mixed revisions; the current rendering coalesces frames, not a cross-query atomic view. The original mixed-version client can still replay historical writes. These risks block deployment. See test report and recovery plan.
