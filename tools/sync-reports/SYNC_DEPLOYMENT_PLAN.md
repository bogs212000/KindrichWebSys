# Deployment plan — do not execute yet

**NO-GO**: candidate has not passed emulator/browser integration, mixed-version or every-module acceptance. Keep existing deployed application unchanged.

Local preparation (from project root): install Firebase CLI / dependencies in approved local environment; use isolated demo project only:
```
npx --yes firebase-tools@13.35.1 emulators:start --project demo-kindrich-sync --config tests/firebase.sync-emulator.json --only auth,firestore,database
```
Serve local source in another terminal, e.g. `python -m http.server 8080 --bind 127.0.0.1`, open `http://127.0.0.1:8080/`. Seed only synthetic test accounts/records using emulator tooling. Verify network traffic is loopback for Auth/Firestore/RTDB. Do not connect real accounts or import production data. If emulators are unavailable, app must remain disconnected rather than fallback. SDK CDN is separate from database connectivity.

After all blockers resolved: compare protected hashes, verify existing paths/fields/rules, complete test matrix with original and new clients, and obtain authorization. Export and preserve pending old browser data before migration/rollout. Coordinate employee transition in a controlled window: old tabs and legacy clients can still overwrite newer records, so mixed-version safety cannot be guaranteed. No changes to live app while development continues. Resolve pending operations before switching clients, or quarantine/export for reviewed recovery. Do not tell employees to clear their cache. Verify the actual hosting hostname (custom domains need allowlist review). Take approved backup and retain last known-good Hosting release ID.

Only after approval, consider an explicitly reviewed Hosting-only release, not a database/rules deploy. Use `firebase deploy --only hosting --project kindrich-8e2bd` only when approved, from reviewed artifact; never run unrestricted `firebase deploy`. Existing `npm run deploy` increments version and deploys, so do not use it now. The six reports and test configuration live under existing Hosting ignore patterns (`tools/**`, `tests/**`).

Post-release: verify representative approved accounts and project reads, explicitly approved test actions, cross-device acknowledgement, pending/failed counts, totals and actual server paths, error codes and Firebase usage; avoid synthetic production business writes without approval. If critical integrity error appears, stop new writes, preserve pending browser operation exports, and roll back Hosting to prior reviewed release through Firebase console. Hosting rollback does not undo database changes; separate authorized data recovery required.
