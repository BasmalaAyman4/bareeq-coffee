# Cashier offline release

## Foundation in this change

The existing cashier entry and push worker share one service worker. The build versions the cashier document and its dependencies. The worker falls back to the cached cashier document on network errors and only intercepts explicit shell URLs. It does not persist API responses. Authentication and selling continue to require existing server checks.

IndexedDB database bareeq-counter, version 2, contains:

| Store | Key | Contents |
| --- | --- | --- |
| metadata | installation-id | Local installation identifier |
| catalog | [organizationId, branchId, employeeId, installationId] | Timestamp, catalog products, categories |
| offline-workspaces | Partition | Lease reference, expiry, allowed methods, pinned option plans, projected stock and cart revision |
| offline-sales | Partition + transaction ID | Immutable sale, payment acknowledgement, receipt fields and request fingerprint |
| offline-queue | Partition + transaction ID | Pending synchronization entry with a partition index |

The local sale journal is implemented and uses one strict read-write transaction.
It resolves only after commit and replays the original receipt for an identical
local request. It uses integer minor currency units and integer millionths of
inventory base units. It has no production caller and accepts only already
verified workspace state from the future enrollment integration. There is
currently no cashier-facing lease enrollment, queue sender, or offline checkout UI.

Catalog writes commit before reporting success. No payment, credential, inventory, or recipe data is collected in this phase. Local partition keys organize data and are not an authorization mechanism. IndexedDB is visible to same-origin scripts; there is currently no offline login or local catalog restoration into the authorized workspace.

## Database reservation implementation

The offline counter allocation migration adds private lease and allocation
records. The owner-authorized allocation operation binds an eligible cashier
and installation identifier to one branch with a maximum eight-hour lease.
It reserves stock atomically in the existing stock balance, so existing
availability and inventory movement checks see the reservation. An open lease
continues to reserve stock after expiry or revocation. The reservation
operations have no browser-facing grants and remain inaccessible from the POS.
Trusted device enrollment, signed workspace snapshots, and safe allocation
settlement still need implementation before any production migration or rollout.

## Server replay implementation

The private replay migration pins an exact cart and payment method using the
authoritative quote and recipe resolver. An authorized cashier session can be
validated by the private operation. A replay consumes its reservation inside
the same transaction as the existing counter order, payment, and inventory
engine. Repeating the same scoped transaction identifier and immutable input
tuple returns the stored outcome. A changed tuple is rejected. A price,
recipe, lease, allowance, or payment conflict records a review outcome, and
the failed order and reservation writes roll back.

The isolated PostgreSQL scenario verifies one collected payment, one 37 g
stock movement, unchanged results after retry, and retention of a mismatched
payment for review. The private cart replay operation also assembles several independently pinned
single-unit options into a sale without pre-registering the final cart. It
scales pinned recipes, checks authoritative line prices, and freezes the
option mix to the transaction ID. Sale and collection occurrence is validated
against the lease window and recorded on the order and payment. Processing
timestamps remain on the replay, inventory ledger, cost snapshots and audit
events. The database scenario covers a two-product cart and a Cairo
business-day boundary. The private operations have no direct browser caller. Allocation closure and release, offline checkout and
receipts, client sync, reconciliation UI, and Active Orders remain pending.

## Development gateway and receipt integration

The device gateway migration binds an existing lease to the hash of a
separate high-entropy credential. The Founder binding action checks the
current session and organization/branch permissions. Workspace and replay
require both the authenticated cashier and possession of the bound
credential. The bareeq-api actions are disabled unless the isolated
environment explicitly sets BAREEQ_OFFLINE_TEST_GATEWAY=enabled. Workspace
issuance additionally requires a P-256 private signing JWK in
BAREEQ_OFFLINE_SIGNING_JWK. Its matching public JWK must be pinned by the
client deployment to use the implemented verification utility. Never
distribute the private key to browsers.

The existing CounterReceipt dialog accepts a local receipt snapshot and
formats it without querying orders or creating a tracking QR. The cashier integration below connects the journal and receipt history to that input.
Founder UI, provision/lease allocation through Edge, persisted workspace
restoration, renewal, automatic synchronization, closure, reconciliation,
Active Orders and heartbeat are not complete. The gateway is not a release
switch for offline selling. PostgreSQL integration exercises the service-only
RPC; it does not simulate Safari/Chromium or prove Edge deployment.

## Cashier integration and local acceptance

The Cashier Dashboard consumes a verified signed workspace and cached employee
session for offline access. The device-orders dialog accepts a fixture
enrollment. Initialize online after the installation identifier and branch
catalog are saved. Use the same installation identifier in the Founder-bound
lease. The loopback browser build requires PUBLIC_SUPABASE_URL,
PUBLIC_SUPABASE_KEY and BAREEQ_LOCAL_OFFLINE_PUBLIC_JWK. Keep the matching
signing key on the isolated Edge server.

The offline cash path uses the existing cart and journal, and opens the
receipt from its local snapshot after commit. Web Locks serialize queue
replay. A saved sale stays in the journal after acknowledgement, retry or
conflict. A persisted uncertain online request blocks offline fallback and
can use its original key for recovery. Offline card checkout is disabled.

Browser acceptance remains pending. The command npx --no-install supabase
start exits with code 1 because Windows Device Guard blocks
node_modules/supabase/bin/supabase.exe. An isolated host authorized to run
the Supabase CLI and Docker is required to exercise the actual browser
flow. PostgreSQL tests and the production build do not replace it.

## Browser acceptance environment check — 17 December 2026

- npx --no-install supabase start exited 1. Windows Device Guard blocked
  D:\bareeq\node_modules\supabase\bin\supabase.exe.
- wsl.exe was present, but both wsl.exe --status and wsl.exe --list --verbose
  reported that WSL was not installed. No usable Linux distro was available.
- docker version failed because docker was not available. No Docker executable
  was found at the standard Docker Desktop paths and no Docker/Podman named
  pipe or running Docker process was found. Service Control Manager access
  was denied, so installed service state could not be established.
- No alternative Supabase executable on PATH or listening local Supabase/API/DB
  port was found. Existing PGlite and offline-journal fixtures do not provide
  the real Auth, REST, and Edge Function stack.
- npm run test:database passed all 62 tests. The cashier browser workflow,
  acceptance screenshots, and physical tablet and thermal printer checks
  were not performed. No production service, backup, or data was touched.

### Required setup on an authorized isolated host

1. Use an approved Linux workstation/VM with a running Docker-compatible
   engine and approved Supabase CLI, or a Windows machine where IT has
   authorized WSL2, a Linux distro, the Docker integration, and the CLI.
   Verify docker version reports both client and server, then start the
   isolated stack with supabase start and confirm supabase status. Use a
   dedicated checkout and project namespace. Keep local services loopback-only.
2. Use the complete repository migrations and synthetic fixtures. Use only the
   disposable database for supabase migration up --local or a fresh local reset.
   Check the fixture creates the branch/profile and organization branch link,
   because the tenant bootstrap links only branches already present when it
   runs. Create real local Auth users, staff roles and organization memberships
   for a test Founder and cashier. Add branch-visible priced products with
   tracked recipes and positive base-unit stock for at least two products.
   Verify the online cashier can log in and load those products first.
3. Serve bareeq-api with an isolated server env file, using supabase functions
   serve bareeq-api --env-file <local-env-file>. Set
   BAREEQ_OFFLINE_TEST_GATEWAY=enabled, BAREEQ_OFFLINE_SIGNING_JWK to a newly
   generated private P-256 signing JWK, and ALLOWED_ORIGINS to the exact local
   cashier origin. Keep the private signing key and service-role key server-side,
   outside Git. Do not reuse production secrets, integrations, or push targets.
4. Build with PUBLIC_SUPABASE_URL explicitly set to the local API URL (normally
   http://127.0.0.1:54321), PUBLIC_SUPABASE_KEY set to its local publishable/anon
   key, and BAREEQ_LOCAL_OFFLINE_PUBLIC_JWK set to the matching public JWK.
   An omitted URL/key falls back to the production public configuration. Use
   npm run build and node scripts/serve.mjs, then use the same loopback cashier
   origin/profile throughout the test so the service worker and IndexedDB agree.
5. Use the cashier device-orders installation ID to allocate the test lease
   using private.offline_counter_allocate in the isolated database fixture with
   the real test Founder user/session claims. Pin one cash option per product
   using private.offline_counter_pin. Bind the lease using offline_bind as the
   Founder and a randomly generated 32-byte device secret encoded as 64 hex
   characters. Use the Cashier device-orders form to initialize the matching
   employee, organization, branch, installation, and lease. Do not log or
   screenshot the secret or enrollment payload.
6. Run the browser workflow against this stack. Seed a fresh profile online
   before cutting connectivity, preserve it for the restart test, and restore
   connectivity before checking the authoritative order, collected payment,
   stock movements, reservations, and Founder business-day report. Capture
   screenshots from the real dashboard only after observing those states.

### Hosted staging alternative

A separate empty Supabase project can supply Auth, Postgres, and Edge without
local Docker. It will not unlock the current cashier build directly:
localOfflineKey() in src/features/counter/offline/register-storage.ts requires
both the browser hostname and the configured API hostname to be loopback.
Use an explicitly authorized, staging-only build configuration that permits
exactly the new staging API origin with a separately pinned staging key,
while keeping the production build disabled. That change is not included in
this diagnostic. Use a runner authorized to run the Supabase CLI to provision
the staging project, explicitly verify the target project reference, apply the
repository migrations, deploy bareeq-api there, and set the same gateway,
signing, and restricted CORS settings there only. Configure staging Auth URLs
for the actual test origin and use only synthetic data and staging credentials.
A hosted project alone does not replace the browser, device-profile, or
desktop thermal printer tests.

## Transaction design and release gates

- Enrollment should issue a time-bounded server lease for one approved employee, branch, and device. Use a server-issued authorization policy and separate device credential; do not infer enrollment from the local installation ID. Revalidate staff access and branch permissions on reconnect. Restrict reconciliation access to the authorized Founder when the employee or device has been revoked.
- Allocate ingredient allowances atomically under branch inventory locks. Online website and cashier availability, inventory writes, and checkout must account for the allocation. Lease expiration stops new offline sales. Do not release unreported allocations on a timer alone because the device may hold completed paid transactions. Close allocations after reconciliation or an audited Founder exception.
- Issue an authoritative versioned price and recipe plan. Pin the lease to that plan and charge only operations covered by its limits. Compute projected availability using base-unit quantities and exact decimal arithmetic.
- Persist each sale, collected payment acknowledgement, receipt snapshot, projection deduction, cart clear, and queue entry in one IndexedDB transaction. Never collect bank credentials or imply browser-side card authorization. Print the local reference from the stored receipt and omit tracking QR until the server returns a registered tracking URL.
- Store an immutable server request digest and canonical response keyed by organization and stable client transaction ID. Compare digests on retry before returning the original order and receipt. Use a single database commit for order, actual payment, stock consumption, and idempotency. Preserve paid exceptions for reconciliation.
- Serialize synchronization with a cross-tab lease. Replay sales first, then dependent preparation transitions in order. Retry transient failures with backoff and surface conflicts. Evaluate the final preparation state before sending notifications, including suppression of a stale Ready event for a Collected order.
- Keep offline selling disabled through staging verification. Verify storage quota, browser restarts, updates with pending transactions, replay after a lost response, revocation, cross-channel allocation races, and physical tablet and printer behavior. Use a freshly verified recovery point before any production schema rollout.

## Snapshot-based offline sales and Founder reconciliation

The snapshot migration initializes authorized cash workspaces with current free
branch balances and pinned base recipes. It makes no new reservations. An
offline sale debits only its local projection at checkout. Replay uses the
existing order, payment and inventory transaction. Stock conflicts retain their
original receipt reference, timestamp, cash amount and recipe requirements.

Founder Orders includes a Sync conflicts filter and a separate collected-cash
subtotal for open issues. After recording actual inventory through existing
inventory workflows, an authorized Founder can retry a snapshot stock conflict.
The retry records one order, one collected payment and the corresponding
inventory movements, using the original sale time for reports. A successful
retry leaves the subtotal and appears in authoritative collections. The retry
is atomic, audited and idempotent. Price, recipe, payment and authorization
conflicts remain available for further review.

The hosted database preflight found no offline leases, positive reservations
or replay conflicts. There were no hosted reservation records to settle.
Legacy installations elsewhere still require the verified lease-closure
procedure before switching workspaces. Expiration alone cannot release
reserved stock. The new snapshot and reconciliation migrations and Pages
release remain pending a freshly verified recovery point. The hosted browser
checkout, restart, synchronization and physical receipt tests remain pending.
