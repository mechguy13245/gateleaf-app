# Gateleaf operations

## Vercel production

The production app uses a dedicated Vercel project, `gateleaf-app`, backed by the private `gateleaf` schema in the shared Supabase Postgres project. Vercel functions run in Tokyo (`hnd1`) beside the database. Each instance connects as the restricted `gateleaf_app` role; no management token, service-role credential or shared database owner credential is deployed. The public landing is a separate `gateleaf-landing` project.

Set these values in the app project's production environment before deployment:

- `GATELEAF_DATABASE_URL`: the transaction-pooler connection for `gateleaf_app`.
- `GATELEAF_DATABASE_SSL_CA`: the trusted database certificate authority, as PEM. TLS certificate validation stays enabled.
- `GATELEAF_ENCRYPTION_KEY`: a stable, separately backed-up 32-byte base64 key. Changing it without migrating the encrypted records makes existing data unreadable.
- `GATELEAF_ORIGIN=https://gateleaf-app.vercel.app`, `GATELEAF_GOOGLE_ENABLED=1`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for the exact production callback.
- `AI_PROVIDER=anthropic`, `ANTHROPIC_MODEL_ID=claude-haiku-4-5-20251001` and the server-only `ANTHROPIC_API_KEY` for the production document reader. Provider selection is explicit; requests never fall back to another processor. Trip plans use the same model unless `ANTHROPIC_PLANNING_MODEL_ID` is set; see [the trip planner](#trip-planner-model-and-streaming).

Apply the versioned migration under `supabase/migrations` using deployment administration access. The runtime role can access only Gateleaf's application tables and read its migration ledger. Transactions protect account changes, revisions, one-use authentication actions and analysis admission across instances. Saved trip contents remain encrypted. Production starts with its own accounts and data; local personal SQLite data is never uploaded automatically.

The app fails closed on Vercel if the hosted database or encryption key is missing. A writable temporary directory is not a durable storage substitute. `.env` files and local databases are excluded from deployment uploads, and production credentials are not assigned to preview deployments. The document-decoding child receives no provider or database secrets; its required runtime packages and fonts are included explicitly in the function trace.

GitHub `main` is the release source. After deployment, verify `/api/health`, anonymous workspace access, sign-up/sign-in, saving and reloading across independent instances, conflicting edits, account deletion, document analysis and the exact Google callback. Keep database backups and the encryption key in separate protected storage. The SQLite backup commands below apply only to local mode; hosted recovery uses Postgres backups and the matching Gateleaf key.

The current Vercel plan rejects Git integration for this private organization repository. Publish the clean, pushed `main` checkout using the supported Vercel CLI:

```sh
vercel deploy --prod --yes --project gateleaf-app
GATELEAF_DEPLOYMENT_URL=https://gateleaf-app.vercel.app GATELEAF_VERIFY_DEPLOYMENT=1 node --import tsx scripts/verify-deployment.ts
```

Confirm the deployment is READY at the pushed commit before running verification. The verifier creates and removes two synthetic accounts, checks saved-trip isolation and conflicting edits, and submits synthetic text, PDF and image inputs to the configured provider. It incurs three analysis requests. Git pushes alone do not publish this project while Git integration is unavailable. Deployment uploads exclude local scripts together with their evaluation fixtures; type checking remains enabled for the uploaded application.

## Run one local instance

Use Node 22.23.x, the full production dependencies, a durable volume, and a separate deployment directory for each build. Keep the active app’s `.next` intact until the replacement has passed checks. The app and decoder use the repository root as the working directory. Include `src/lib/ai/decode.mjs` in the runtime.

```sh
npm ci
npm run build
npm run start:managed
```

The [supervisor](../scripts/supervise.mjs) binds the app to 127.0.0.1 on port 3026, restarts a crashed child and probes [readiness](../src/app/api/health/route.ts) every 15 seconds. Three consecutive failures trigger a graceful stop with a 10-second deadline and restart. Startup backoff doubles up to one minute. Stop the supervisor with SIGTERM before switching builds. The monitor needs its own host process manager to survive a machine reboot.

A healthy probe returns HTTP 200 with a single ready status. An unavailable database or key returns 503 without paths or secrets. The probe checks local availability and triggers cleanup at most every five minutes. It makes no provider calls. Check the independent provider status in Documents. Expired or unavailable access stops the queue. Keep the tab open, enter details manually or retry after an operator refreshes the provider credentials and restarts the service. Never send AWS credentials or Claude keys to a browser.

For a self-hosted SQLite pilot, run a single unprivileged replica on a persistent disk with a stable, separately managed 32-byte base64 key, and set `GATELEAF_ORIGIN` to the exact HTTPS origin. Use a TLS reverse proxy with request limits and timeouts. Monitor the probe externally, disk capacity, restore success, server errors and provider availability. Do not log cookies, headers, query strings, forms, extracted documents, keys or response bodies. Configure no caching on private routes. Keep the supervisor and decoder in a constrained service with OS memory, CPU and process limits. Native codecs need additional OS-level isolation. The short-lived Node child and its JS permission restrictions alone are insufficient to sandbox hostile native code.

No public deployment or external security audit is implied by these checks. Before real paperwork, review the filing guidance, data processors, host security, independent upload isolation, secret rotation, deletion procedures and alert ownership.

## Trip planner model and streaming

Itineraries and their repair use a planning model; the brief step and the document reader keep the reader model (GL-036).

| Provider | Planning model setting | Default |
| --- | --- | --- |
| Bedrock | `BEDROCK_PLANNING_MODEL_ID` | `us.anthropic.claude-sonnet-4-6` |
| Anthropic | `ANTHROPIC_PLANNING_MODEL_ID` | the configured `ANTHROPIC_MODEL_ID` |

- The credential must be allowed to call the planning model. There is no fallback to another model or provider: an unavailable planning model shows the planner's "temporarily unavailable" recovery. Production is unchanged until `ANTHROPIC_PLANNING_MODEL_ID` is set; confirm the production key can call the chosen model (for example `claude-sonnet-4-6`) and repeat a hosted build before relying on it.
- Each plan request makes one draft call, at most one automatic retry and at most one repair call, inside an 80-second budget. `/api/plan` declares `maxDuration = 90`. Vercel documents a 300-second Hobby limit with Fluid compute, which it enables by default; check the project's Functions setting before lowering it. Active-CPU billing pauses while the function waits for the provider.
- Clients that send `Accept: application/x-ndjson` receive one JSON event per line: the real stage (`drafting`, `finishing`, `checking`, `repairing`, `retrying`), each completed `day`, then the final `plan` or an `error`. The response uses `Cache-Control: no-transform` so compression and proxies don't hold it back; keep any reverse proxy from buffering it. Bedrock streaming sends Anthropic's fine-grained tool streaming header; without it every day arrives at once at the end. The Anthropic adapter and older clients get the single JSON response.
- `scripts/planning-live.ts` runs the live pipeline on synthetic ICP briefs and reports success, latency, first streamed day and the issues the check found. It makes billed provider calls; set `BEDROCK_PLANNING_MODEL_ID` to compare models.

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

Gateleaf stores its paperwork in private Postgres tables on Vercel and encrypted SQLite in local mode. Google sign-in uses the shared Supabase Auth service. The `gateleaf` schema, restricted role `gateleaf_app` and ledger `gateleaf.schema_migrations` belong only to Gateleaf. The private bucket `gateleaf-private` remains reserved and unused. Gateleaf never reads VidLash profile rows or other apps' tables. No raw documents are stored.

Set `GATELEAF_GOOGLE_ENABLED=1`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the existing `NEXT_PUBLIC_` names also work). Set `GATELEAF_ORIGIN` to the exact HTTPS app origin outside local development. Add exactly `<origin>/auth/gateleaf/callback` to the shared project's redirect allowlist, preserving other apps' entries. Google must be configured and enabled in Supabase. The two local callbacks for `127.0.0.1:3026` and `localhost:3026` have been configured. `/auth/gateleaf/confirm` is not implemented because Gateleaf does not offer Supabase email sign-in. Never use the management token or secret key in a browser bundle or as a publishable key.

The server uses the official Supabase Auth SDK with PKCE. A ten-minute, one-use encrypted HttpOnly cookie holds the temporary verifier. Supabase verifies the returned user before a separate same-origin completion step creates the Gateleaf session; this step also checks that the initiating account has not changed. This preserves rotation of the existing Strict session cookie. The temporary Supabase session is signed out with `scope: "local"`, and provider tokens are never retained. The popup returns a random flow marker and the Gateleaf alias to the original tab; both must match before retaining and saving guest work. Cancelled attempts remain cancelled even if a provider request is still in flight or the browser leaves its popup open. Completion and cancellation use an atomic database decision; a cancellation that arrives after sign-in reports that fact. Google sign-in creates a separate account from existing local alias accounts; there is no implicit email matching or account merging.

Gateleaf's cookies use only Gateleaf-specific names (`__Host-` on HTTPS). Signing out or deleting a Gateleaf account never deletes a shared Auth identity or signs out other apps. Google account deletion requires a Google sign-in within ten minutes and explicit confirmation. Reauthentication must use the same Google identity. Password recovery applies only to local accounts; Google accounts recover access through Google. SQLite backup and restore preserve Google identity mappings while clearing all sessions and pending callbacks. The hosted callback is `https://gateleaf-app.vercel.app/auth/gateleaf/callback`; its additive allowlist entry preserves the other apps' redirects and shared provider settings.
