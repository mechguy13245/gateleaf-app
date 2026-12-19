# Gateleaf pilot operations

## Run one instance

Use Node 22.23.x, the full production dependencies, a durable volume, and a separate deployment directory for each build. Keep the active app’s `.next` intact until the replacement has passed checks. The app and decoder use the repository root as the working directory. Include `src/lib/ai/decode.mjs` in the runtime.

```sh
npm ci
npm run build
npm run start:managed
```

The [supervisor](../scripts/supervise.mjs) binds the app to 127.0.0.1 on port 3026, restarts a crashed child and probes [readiness](../src/app/api/health/route.ts) every 15 seconds. Three consecutive failures trigger a graceful stop with a 10-second deadline and restart. Startup backoff doubles up to one minute. Stop the supervisor with SIGTERM before switching builds. The monitor needs its own host process manager to survive a machine reboot.

A healthy probe returns HTTP 200 with a single ready status. An unavailable database or key returns 503 without paths or secrets. The probe checks local availability and triggers cleanup at most every five minutes. It makes no provider calls. Check the independent provider status in Documents. Expired or unavailable access stops the queue. Keep the tab open, enter details manually or retry after an operator refreshes the provider credentials and restarts the service. Never send AWS credentials or Claude keys to a browser.

For a hosted pilot, run a single unprivileged replica on a persistent disk with a stable, separately managed 32-byte base64 key, and set `GATELEAF_ORIGIN` to the exact HTTPS origin. Use a TLS reverse proxy with request limits and timeouts. Monitor the probe externally, disk capacity, restore success, server errors and provider availability. Do not log cookies, headers, query strings, forms, extracted documents, keys or response bodies. Configure no caching on private routes. Keep the supervisor and decoder in a constrained service with OS memory, CPU and process limits. Native codecs need additional OS-level isolation. The short-lived Node child and its JS permission restrictions alone are insufficient to sandbox hostile native code.

No public deployment or external security audit is implied by these checks. Before real paperwork, review the filing guidance, data processors, host security, independent upload isolation, secret rotation, deletion procedures and alert ownership.

## Save, recovery and deletion

- Confirmed information, drafts and evidence excerpts are encrypted inside the trip. The original upload and unconfirmed notes remain in the current tab. Mask pasted identifiers and box out private regions on JPG or PNG copies. For PDF input, prepare a redacted copy externally or mask a screenshot. Inspect the result before review.
- Schedule edits and reply edits coalesce for 550 ms. The app attempts to flush on navigation, reconnection and when hidden. Wait for **Draft saved** before closing. If the connection fails, keep the tab open. On a version conflict download the draft, then reload the accepted copy. Never overwrite another browser’s newer revision. A private JSON backup contains readable trip details, document excerpts and filing history. In **My trips → Restore a JSON backup**, choose a trusted backup and review the preview. Restoring creates a new private trip with a fresh ID and clears schedule review and hotel exceptions. Original uploads, account access and invitations are excluded.
- Saving a trip sets its deletion date to the later of 30 days from the save or its existing expiry. **Keep longer** lets the owner of the private copy extend it through the end of a chosen local date. Other travelers keep their own expiry. Reads, login and sharing status never renew the deadline. A seven-day in-app reminder offers export. An offline host purges expired records on the next workspace access or managed health check. No emails are sent. Guest changes disappear on page exit.
- Choose the one-time recovery code option during sign-up or use **Account → Get recovery code** and confirm the current password. Store the one-use code separately. Use **Forgot password?** with the username and code to replace a forgotten password. A reset rotates the code, removes all Gateleaf sessions and pending invitations for that account, then requires a normal sign-in. Without a previously saved code or password, access cannot be recovered. This local mechanism has no out-of-band notifications. See [NIST saved recovery codes](https://pages.nist.gov/800-63-4/sp800-63b.html) and [OWASP password reset guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) for the underlying design considerations.

## Backup and restore drill

Use a private parent directory outside the checkout and new destination names. Set `GATELEAF_DATA_DIR` and provide the original `GATELEAF_ENCRYPTION_KEY` from secret storage. For local testing only, the CLI can read the current data directory’s local key. The CLI never copies this key. Protect the backup volume and manage its access, retention and destruction separately.

```sh
npm run backup -- /private/backups/gateleaf-01
npm run restore -- /private/backups/gateleaf-01 /private/restore/gateleaf-01
```

Both commands use SQLite’s online backup API. They reject an existing destination and validate the schema, key, SQLite consistency, foreign keys and decryption of current trips. They remove expired records, sessions, invitations, recovery codes and request counters from the copy. A failed validation removes the incomplete destination. Credentials and saved paperwork in a restored snapshot reflect its date. Reconcile newer password changes, deletions and revocations before reopening access. Existing users need new recovery codes after a restore.

Test the restored directory in isolation with the original key, verify the expected accounts and current records, then stop the current instance before switching its data directory. Keep the previous directory private until rollback is ruled out. Do not reactivate deleted data. The [automated drill](../tests/operations.test.ts) exercises a synthetic trip, wrong key, empty database, corrupted data and revoked sessions. It never backs up a developer’s live data.

## Optional usability counts

Set `NEXT_PUBLIC_GATELEAF_METRICS=1` at build and runtime to enable anonymous counters. The default is off. Run `npm run metrics` on the host to see day, event and count for the past 30 UTC days. Counts are pruned on ingestion. The endpoint accepts a fixed [event list](../src/lib/metrics.ts), rejects request payloads, honors Do Not Track and Global Privacy Control, and has no public reporting endpoint.

The browser records each event at most once per page load. For a new trip, the first useful result is a saved or staged fact, schedule row or confirmed checklist scope. The one-minute and five-minute counters group time to first result and reviewed schedule. They count page-level events. A person can open more than one page. A gap between opening, review and export suggests where to observe a traveler. Exclude demos, test traffic and internal runs when interpreting counts.

## Shared project boundaries

This release runs local encrypted SQLite and Gateleaf alias accounts. No shared database migration is required. If shared Supabase authentication is enabled later, reserve private schema `gateleaf`, restricted role `gateleaf_app`, ledger `gateleaf.schema_migrations` and private bucket `gateleaf-private` only if storage becomes necessary. Do not store raw documents. Keep session cookies under a Gateleaf-specific prefix and use only local session sign-out. Gateleaf account removal must delete only Gateleaf data. Never modify shared Auth identities, settings, redirect lists, public tables or other apps’ data. The proposed paths `/auth/gateleaf/callback` and `/auth/gateleaf/confirm` remain disabled until separately configured and verified.
