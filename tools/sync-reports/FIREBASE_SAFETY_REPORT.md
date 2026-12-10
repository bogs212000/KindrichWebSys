# Firebase safety report — December 10, 2026

Local extraction from uploaded archive. Original branch main; created local `sync-checkpoint-20261210` at original HEAD and `local/firebase-sync-repair` branch. Original uncommitted binary diff preserved alongside archive root. Original worktree edits retained, including pre-existing rule/config differences from Git HEAD. No git push, deployment, production migration, production Auth operation, database read/write, or restore executed.

SHA-256 before and after (identical):
```text
bca1781b2aca3fce5f77097317edbfb92d670930d3e311d066aa3285e0b1b6f2  .firebaserc
d0c1eb4b93fb5f30e3f30329a9002accffecc2e9f51002e20791cbf21c39a58a  firebase.emulator.json
324be483c38085270c37e8b8c8dd59ac68592c2b69bb7ee7a21606cb990a8062  firebase.json
9939216e8f365f076642b4c9da3d585a18c6962ece0515dd1b9d148311d318ac  database.rules.json
5e91322b25a2008381a9dad214d4554a61116622f5d54a25b69a18d9dde16cf9  firestore.rules
6d4aadc812a1f4e3b159a43e0d8c3e94f54f4abfa24ce191a73a3ce8a5e0caa1  firestore.rules.migration-draft
a8b480e937ba3c426a2d41c89ff34f52eb0363c5535e7ff70ee318ba85f11ef7  tools/deploy-hosting.js
a54a3576ed47bfe20fa252006b6daa2cc7cf73ae76ca525b20042c5ac105ce98  tools/firestore-deploy-guard.js
```

Verification:
```text
.firebaserc: OK
firebase.emulator.json: OK
firebase.json: OK
database.rules.json: OK
firestore.rules: OK
firestore.rules.migration-draft: OK
tools/deploy-hosting.js: OK
tools/firestore-deploy-guard.js: OK
```

New local emulator configuration is separate under tests; existing Firebase rules/config/deploy guard are byte-for-byte unchanged. Security concerns requiring separate approval: current rules allow broad authenticated/anonymous reads; approved-user writes not company-scoped; RTDB presence rules have broad path access. No guarantee of tenant isolation or mixed-version safety under current rules. Existing production Hosting config values retained in source; development uses synthetic project and emulator connectors on other hostnames. No production service was contacted. Full integration remains blocked.
