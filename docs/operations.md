# Gateleaf operations

## Vercel production

The production app uses a dedicated Vercel project, `gateleaf-app`, backed by the private `gateleaf` schema in the shared Supabase Postgres project. Vercel functions run in Tokyo (`hnd1`) beside the database. Each instance connects as the restricted `gateleaf_app` role; no management token, service-role credential or shared database owner credential is deployed. The public landing is a separate `gateleaf-landing` project.

Set these values in the app project's production environment before deployment:

- `GATELEAF_DATABASE_URL`: the transaction-pooler connection for `gateleaf_app`.
- `GATELEAF_DATABASE_SSL_CA`: the trusted database certificate authority, as PEM. TLS certificate validation stays enabled.
- `GATELEAF_ENCRYPTION_KEY`: a stable, separately backed-up 32-byte base64 key. Changing it without migrating the encrypted records makes existing data unreadable.
- `GATELEAF_ORIGIN=https://gateleaf-app.vercel.app`, `GATELEAF_GOOGLE_ENABLED=1`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for the exact production callback.
- `AI_PROVIDER=anthropic`, `ANTHROPIC_MODEL_ID=claude-haiku-4-5-20251001` and the server-only `ANTHROPIC_API_KEY` for the production document reader. Provider selection is explicit; requests never fall back to another processor. Trip plans use the same model unless `ANTHROPIC_PLANNING_MODEL_ID` is set; see [the trip planner](#trip-planner-model-and-streaming).

For signed-in AI requests, configure the billing connection and apply the [AI usage migration](../supabase/migrations/202612300001_gateleaf_ai_usage.sql) before the app rollout. Follow the [credit checks and account closure procedure](payments.md#ai-credit-use).

Apply the versioned migrations under `supabase/migrations` using deployment administration access. A fresh database takes them in filename order. Hosted production applied `202612190051` before `202612190041`; neither depends on the other. `202612190051_gateleaf_plan_shares.sql` adds the `plan_shares` table for read-only plan links (GL-052); until it is applied, creating or opening a link fails while the rest of the app keeps working. Apply `202612190041_gateleaf_shared_trips_retention` before deploying the release that shares trip details and keeps trips until after travel; until that migration is recorded in `gateleaf.schema_migrations`, the app fails closed in hosted mode. The runtime role can access only Gateleaf's application tables and read its migration ledger. Transactions protect account changes, revisions, one-use authentication actions and analysis admission across instances. Saved trip contents remain encrypted. Production starts with its own accounts and data; local personal SQLite data is never uploaded automatically.

The app fails closed on Vercel if the hosted database or encryption key is missing. A writable temporary directory is not a durable storage substitute. `.env` files and local databases are excluded from deployment uploads, and production credentials are not assigned to preview deployments. The document-decoding child receives no provider or database secrets; its required runtime packages and fonts are included explicitly in the function trace.

GitHub `main` is the release source. After deployment, verify `/api/health`, anonymous workspace access, sign-up/sign-in, saving and reloading across independent instances, conflicting edits, account deletion, document analysis and the exact Google callback. For plan sharing, create a link from a saved synthetic trip, open it in a fresh browser, check that its `og:url` and `og:image` use the production `GATELEAF_ORIGIN`, then stop it and confirm the friendly unavailable page. Keep database backups and the encryption key in separate protected storage. The SQLite backup commands below apply only to local mode; hosted recovery uses Postgres backups and the matching Gateleaf key.

Since 19 December 2026 (GL-057), the repository is public and the `gateleaf-app` Vercel project is linked to it through Vercel's Git integration, with production branch `main`. **Every push to `main` starts a production deployment.**
- Run lint, types, unit tests, the build and the affected browser suites before pushing. GitHub Actions runs alongside the deployment; it does not gate it.
- If the free plan's daily deployment limit is reached, that push is not deployed. Deploy again after the limit resets, with a new push or `vercel redeploy` of the latest `main` deployment; Vercel does not retry by itself.
- The CLI path remains a fallback for a clean, pushed `main` checkout:

```sh
vercel deploy --prod --yes --project gateleaf-app
GATELEAF_DEPLOYMENT_URL=https://gateleaf-app.vercel.app GATELEAF_VERIFY_DEPLOYMENT=1 node --import tsx scripts/verify-deployment.ts
```

Confirm the deployment is READY at the pushed commit before running verification. Git deployments record the commit SHA in the deployment metadata.

The verifier:
- creates and removes two synthetic accounts;
- checks saved-trip isolation and conflicting edits;
- submits synthetic text, PDF and image inputs to the configured provider, which uses three analysis requests.

Deployment uploads exclude local scripts and their evaluation fixtures. Type checking remains enabled for the uploaded application.

## Run one local instance

Use Node 22.23.x, the full production dependencies, a durable volume, and a separate deployment directory for each build. Keep the active app’s `.next` intact until the replacement has passed checks. The app and decoder use the repository root as the working directory. Include `src/lib/ai/decode.mjs` in the runtime. A deployment folder may link `node_modules`, the decoder or the folder itself elsewhere; the decoder's read permissions follow the resolved paths (GL-031). If file reading fails anyway, travelers are told to paste the booking text and the server logs only `Gateleaf file decoder unavailable: <code>`.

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
- Every successful save recomputes the trip's deletion date (GL-042). A trip with known dates is kept until 30 days after it ends, and never less than 30 days after the last save. The trip end is the latest known travel date: departure, return, stays, schedule days or draft dates. A trip with no dates yet is kept 90 days after the last save. A kept date lasts to the end of that day in India time. A computed date is capped at two years after the save so a mistyped year cannot keep records indefinitely. **Keep longer** extends the owner's own copy through a chosen local date, and a recomputed date never shortens it (`trips.kept`). Other travelers keep their own dates. Reads, login and sharing status never renew the deadline. Trips saved under the earlier 30-day rule move, when read or before purge, to the date their last save now earns; their old date stays as a floor. The open trip shows the date and reason. From seven days before deletion, the open trip and **My trips** warn, with a one-tap extension and backup download. An offline host purges expired records on the next workspace access or managed health check. No emails are sent. Guest changes disappear on page exit.
- Shared trip details (GL-041) are assembled on the server for each workspace read from a fixed whitelist: plan outline, flight dates, stays and Schedule of Stay days. The organizer's row is decrypted only to build that view for a companion in the same room while sharing is on (`trips.shared`). Groups formed or invited before the migration start unshared. Links from this release are marked `invitations.disclosed`. Between the hosted migration and the deploy, a trigger keeps the room of any link the earlier release issues unshared. The anonymous invitation preview is rate limited per link and service-wide. Copying into a companion's trip is an explicit save to the companion's own row.
- Plan links (GL-052) are read-only snapshots of one saved trip's provisional outline: title, days, overnight bases, rough dollar estimates, transport advice and tips. Links saved before GL-060 hold rupee estimates and read as dollars. They exclude the request, brief, summary, assumptions, questions, documents and people. The token is stored only as a keyed digest; the snapshot and the owner's copy of the token are encrypted with the Gateleaf key. A link lasts 30 days or until its trip's deletion date if sooner, and is not renewed by views. **Update the shared plan** replaces the snapshot behind the same URL and restarts that period. Stopping a link, deleting its trip, the trip expiring or deleting the account removes it. Reads purge expired links at most every five minutes per instance, and every link creation purges them too. Guests cannot create links. The PDF download is generated in the browser and is not stored.
- Choose the one-time recovery code option during sign-up or use **Account → Get recovery code** and confirm the current password. Store the one-use code separately. Use **Forgot password?** with the username and code to replace a forgotten password. A reset rotates the code, removes all Gateleaf sessions and pending invitations for that account, then requires a normal sign-in. Without a previously saved code or password, access cannot be recovered. This local mechanism has no out-of-band notifications. See [NIST saved recovery codes](https://pages.nist.gov/800-63-4/sp800-63b.html) and [OWASP password reset guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) for the underlying design considerations.

## Backup and restore drill

Use a private parent directory outside the checkout and new destination names. Set `GATELEAF_DATA_DIR` and provide the original `GATELEAF_ENCRYPTION_KEY` from secret storage. For local testing only, the CLI can read the current data directory’s local key. The CLI never copies this key. Protect the backup volume and manage its access, retention and destruction separately.

```sh
npm run backup -- /private/backups/gateleaf-01
npm run restore -- /private/backups/gateleaf-01 /private/restore/gateleaf-01
```

Both commands use SQLite’s online backup API. They reject an existing destination and validate the schema, key, SQLite consistency, foreign keys and decryption of current trips. They remove expired records, sessions, invitations, plan links, recovery codes and request counters from the copy, so a restored snapshot cannot revive a stopped link. A failed validation removes the incomplete destination. Credentials and saved paperwork in a restored snapshot reflect its date. Reconcile newer password changes, deletions and revocations before reopening access. Existing users need new recovery codes after a restore.

Test the restored directory in isolation with the original key, verify the expected accounts and current records, then stop the current instance before switching its data directory. Keep the previous directory private until rollback is ruled out. Do not reactivate deleted data. The [automated drill](../tests/operations.test.ts) exercises a synthetic trip, wrong key, empty database, corrupted data and revoked sessions. It never backs up a developer’s live data.

## Optional usability counts

Set `NEXT_PUBLIC_GATELEAF_METRICS=1` at build and runtime to enable anonymous counters. The default is off. Run `npm run metrics` on the host to see day, event and count for the past 30 UTC days. Counts are pruned on ingestion. The endpoint accepts a fixed [event list](../src/lib/metrics.ts), rejects request payloads, honors Do Not Track and Global Privacy Control, and has no public reporting endpoint.

The browser records each event at most once per page load. For a new trip, the first useful result is a saved or staged fact, schedule row or confirmed checklist scope. The one-minute and five-minute counters group time to first result and reviewed schedule. They count page-level events. A person can open more than one page. A gap between opening, review and export suggests where to observe a traveler. Exclude demos, test traffic and internal runs when interpreting counts.

## Shared project boundaries

Gateleaf stores its paperwork in private Postgres tables on Vercel and encrypted SQLite in local mode. Google sign-in uses the shared Supabase Auth service. The `gateleaf` schema, restricted role `gateleaf_app` and ledger `gateleaf.schema_migrations` belong only to Gateleaf. The private bucket `gateleaf-private` remains reserved and unused. Gateleaf never reads VidLash profile rows or other apps' tables. No raw documents are stored.

Set `GATELEAF_GOOGLE_ENABLED=1`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the existing `NEXT_PUBLIC_` names also work). Set `GATELEAF_ORIGIN` to the exact HTTPS app origin outside local development. Add exactly `<origin>/auth/gateleaf/callback` to the shared project's redirect allowlist, preserving other apps' entries. Google must be configured and enabled in Supabase. The two local callbacks for `127.0.0.1:3026` and `localhost:3026` have been configured. `/auth/gateleaf/confirm` is not implemented because Gateleaf does not offer Supabase email sign-in. Never use the management token or secret key in a browser bundle or as a publishable key.

The server uses the official Supabase Auth SDK with PKCE. A ten-minute, one-use encrypted HttpOnly cookie holds the temporary verifier. Supabase verifies the returned user before a separate same-origin completion step creates the Gateleaf session; this step also checks that the initiating account has not changed. This preserves rotation of the existing Strict session cookie. The temporary Supabase session is signed out with `scope: "local"`, and provider tokens are never retained. The popup returns a random flow marker and the Gateleaf alias to the original tab; both must match before retaining and saving guest work. If the popup is blocked, or the browser is a known in-app browser such as Instagram or WhatsApp, the same flow runs as a same-tab redirect (GL-044). A ten-minute tab marker bound to that flow brings back the eligible planning and note draft, and finishes an invitation or a deletion re-check. Work that tab recovery excludes is named before leaving. Cancelled attempts remain cancelled even if a provider request is still in flight or the browser leaves its popup open. Completion and cancellation use an atomic database decision; a cancellation that arrives after sign-in reports that fact. Google sign-in creates a separate account from existing local alias accounts; there is no implicit email matching or account merging.

Gateleaf's cookies use only Gateleaf-specific names (`__Host-` on HTTPS). Signing out or deleting a Gateleaf account never deletes a shared Auth identity or signs out other apps. Google account deletion requires a Google sign-in within ten minutes and explicit confirmation. Reauthentication must use the same Google identity. Password recovery applies only to local accounts; Google accounts recover access through Google. SQLite backup and restore preserve Google identity mappings while clearing all sessions and pending callbacks. The hosted callback is `https://gateleaf-app.vercel.app/auth/gateleaf/callback`; its additive allowlist entry preserves the other apps' redirects and shared provider settings.
