# Phase 2 release status

## Automatic order inventory consumption — 2026-12-04 (hosted backend deployed)

Migration `20261204173909_order_inventory_consumption.sql` applied remotely as `20261204174857`. The existing create/transition RPCs now trigger the centralized ledger transaction through their final server-owned order event. Recipe plans freeze the selected variant/fulfillment/modifier versions at submission; paid immediate counter sales consume immediately, queued website orders consume when preparation begins. Completion is idempotent; cancellation before preparation consumes nothing, and after preparation preserves used ingredients. Pending InstaPay does not consume until verified and prepared. Strict missing-recipe and insufficient-stock enforcement was explicitly approved; explicitly untracked recipes are allowed. One existing completed test order was inspected (2 Iced Caramel Macchiatos, 18.5 g beans each, plus other ingredients); no historical changes were made because cups/lids/ice/straws have zero recorded balance. Hosted verification confirmed the trigger, RLS, browser execution denial, unchanged 12,000 g coffee balance, and unchanged historic order/movements. No live test fixtures were inserted.

Disposable PostgreSQL tests run the actual order quote/create/transition/receipt RPCs and migrations, covering the 37 g deduction, rollback on shortage, missing recipes, duplicate orders, frozen recipe versions, verified InstaPay, cancellation, fulfillment/modifiers, exact historical cost allocation and role isolation. The movement query includes order reference, branch and all-filtered signed inventory valuation; frontend movement breakdown remains page-scoped. Daily reports separately expose recorded consumption costs. The frontend is built locally; public frontend publishing remains separate from backend deployment. Reservation and effective availability integration are still separate future work.

## Stock entry improvements — 2026-12-04

The `stock_entry_units` migration (local `20261204124328`, hosted `20261204124851`) is deployed. It adds a narrow authenticated stock entry RPC and a unique per-branch opening-stock index. The shared stock-entry form uses g/kg, ml/L, piece/carton conversions with explicit pack size; purchase packs remain supplier-specific. Opening quantity and selected-unit price are multiplied on the server. Wastage uses current weighted-average valuation and a stable reason code with notes. Physical-count adjustments compare the displayed quantity and value against the locked current balance, preserve historical cost, and are identified as manual adjustments; formal stock count approval remains a separate action. All entries use the immutable ledger and existing permission and request-idempotency checks. No production stock fixtures were created.

Local tests exercise conversion, historical costing, duplicate/retried submissions, branch isolation, quantity validation and stale snapshots. PGlite serializes connections; overlapping submissions in the test are not a hosted multi-connection load test. Recipe versioning is tested but automatic order consumption is still not implemented. The frontend build is local; publishing the new frontend is separate from deploying the database migration.

## Founder dashboard continuation — 2026-12-04 (hosted backend deployed)

On December 4, at the user's explicit request, the following tested migrations were applied to the existing Bareeq Supabase project (remote migration versions): `management_modules` 20261204121532, `management_queries` 20261204121539, `management_dashboard_completion` 20261204121548, `confirmed_collections_only` 20261204121643. Verified all 104 existing products are linked to the organization, all five management tables have RLS enabled, the public management RPCs grant authenticated but not anonymous execution, and inventory/procurement/recipes/stock_counts/expenses entitlements are enabled. The confirmed-collections function and index are present. No sample operational data was inserted. Live signed-in browser verification remains to be performed by the founder. The previous local-only notes describe the state before this deployment.

The management migrations now provide recipe versioning, manual stock counts, operating expenses and an employee membership listing. The new forward migration `20261204120000_management_dashboard_completion.sql` links future legacy menu products to their recipe catalog, applies count status and search filters before pagination, calculates count KPIs across matching records, and enables the three existing management transaction modules for Bareeq. The migration has been tested in an isolated database; it has not been applied to hosted Supabase. Do not blindly push migrations given the remote history mismatch below.

Recipe estimates now fetch ingredient balances by selected item IDs and branch rather than the current search page; missing valuation is shown as unknown and modifier-only costs do not claim a product margin. Approved stock count CSVs include all paginated count lines and their recorded variance values. The management database tests are included in the default and database-specific test scripts.

Remaining release gates: automatic reservation and consumption from website/cashier orders, actual historical COGS and profitability, full employee provisioning and permission editing, count scheduling, transfers, batch/expiry management, low-stock notification delivery, tenant isolation of the legacy commerce system, and hosted integration/device testing. Recipes are currently configurations, not an active order-deduction engine. No production records were modified by this continuation.

The entries below describe the earlier December 3 release, not the current local implementation.

This work is incremental. On 2026-12-03 the user explicitly requested activation for Bareeq. The additive tenant foundation, inventory/procurement tables and RPCs, and Bareeq inventory/procurement entitlements were deployed. Existing commerce tables/functions were not changed by this release; no sample stock, purchases or orders were inserted. No second operational business was enabled. The updated frontend is built and served locally at http://127.0.0.1:5176/founder/; GitHub Pages has not been updated.

## Activation verification, 2026-12-03

- All 89 automated tests passed; TypeScript and the 113-page production build passed.
- Hosted authenticated-role read with the existing founder's live session context returned Bareeq, its authorized Helwan branch and procurement enabled. This was a read-only transaction rolled back afterward; no tokens or passwords were retrieved.
- Inventory/procurement are enabled, while recipes, stock counts, expenses and advanced reports remain disabled. Stock starts empty for real data entry.
- Founder navigation now uses a responsive side rail and shared UIButton components. Inventory contains overview, items, vendors, purchases and movements. Shared forms, dialogs and tables remain in use.
- Local browser reaches the actual Founder login page. Signed-in visual verification requires the user to sign in; it has not been claimed complete.
- Security advisors reported no new warning: existing leaked-password-protection warning remains, and private server-only tables intentionally have default-deny RLS.
- Hosted migration versions differ from local filenames: tenant_foundation 20261203185901 (local 20261203032320), inventory_procurement 20261203185911 (local 20261203034220), inventory_queries 20261203185917 (local 20261203034844), enable_bareeq_inventory 20261203185938 (local 20261203185920). Do not replay these migrations or run blind db push; reconcile migration history first.

## Implemented locally

- Additive tenant foundation migration: organizations, settings, organization/branch mapping, memberships, branch grants, private role/permission map, feature entitlements, organization audit records.
- Existing branch/staff IDs retained; one Bareeq organization bootstrapped. New module entitlements default OFF.
- Private permission lookup checks the authenticated user's live session, session expiry, membership, organization state, legacy staff revocation and branch authorization. Membership/role/entitlement writes are not granted to browsers.
- Composite foreign keys block cross-organization branch membership. New-table RLS is default deny with explicit read policies. Public invoker settings RPC delegates to a narrowly authorized private transaction; optimistic versions prevent lost updates and audit insertion commits with the settings change.
- Founder settings integration with organization-scoped/user-scoped caching. Missing foundation tables are tolerated only during rollout; actual errors show recovery. It edits business-management name/site metadata; existing menu/payment settings remain in their existing screens. No claim that stock policy flags already affect orders.
- Fixed printed operator label to `Karim GAMAL` as requested.
- Removed unused Firebase hosting configuration and obsolete footer link. Retained GitHub Pages deployment and documented future domain cutover.
- Separate collections report repair excludes unpaid/pending payments and uses confirmed payment timestamps in branch timezone. Cancelled orders with retained collected funds remain cash collections until an explicit refund is recorded. This is a cash collection metric, not profit or net sales.

## Not implemented or not verified

Inventory items, units/conversions, vendors, purchases/receiving/returns, weighted-average stock valuation, opening stock, waste and adjustments are implemented. Recipes, automatic order reservations/consumption, physical counts, transfers, expenses, advanced reports, exports, low-stock events, subscription billing, tenant provisioning UI and full legacy commerce tenant isolation remain planned. Do not expose navigation for those unfinished modules. The separate confirmed-collections repair remains local and was not deployed with inventory activation.

The local isolated database tests exercise real PostgreSQL SQL/RLS semantics through PGlite. Auth service/session creation is a fixture. They do not verify hosted Auth/PostgREST, multiple database connections, Web Push, device behavior, production migration performance or online payment workflows. Those remain staging release gates.

## Required next migration work

1. Reconcile remote/local migration versions and definitions on staging. Preserve both the live counter behavior and published function ACLs. Do not automatically replay missing historical versions into production.
2. Verify a production recovery backup and restore procedure. Confirm plan-specific backup/staging availability; do not create paid resources without approval.
3. Apply the foundation and report repair on staging, run the same SQL authorization scenarios with actual Supabase Auth users, and review database advisors.
4. Migrate legacy catalog/order/payment/report/storage/RPC/worker paths before onboarding another operational tenant. Global `staff_roles` and public catalog policies are not a tenant boundary.
5. Continue inventory/procurement transactions and Founder pages on the tested foundation; then recipes/order integration, control/reporting and complete regression.

## Local verification

Owner chose database-only local verification for now. Docker Desktop and WSL are absent; do not install them or claim a full local Supabase stack is running. No hosted staging project was created or charged. Full Auth/PostgREST/concurrent-session/browser integration remains unverified.

The old `test:live` harness previously hardcoded the production project. It now requires an explicit loopback `TEST_SUPABASE_URL` and local `TEST_SUPABASE_KEY`, rejects hosted URLs and HTTP redirects, and writes run artifacts under ignored `work/`. Existing test fixture product/branch IDs must be provisioned in that isolated local database before use. It was not run against production.

Run `npm run typecheck`, `npm test`, and `npm run build`. Database tests are in `tests/tenant-foundation.test.mjs` and `tests/collections-report.test.mjs`. They create isolated disposable in-memory data only; never production orders or organizations.

Verified on 2026-12-03: TypeScript check passed; all 75 automated tests passed (including the isolated SQL/RLS and collection-timezone tests); production build generated 113 prerendered pages; `git diff --check` passed. This does not mark the pending inventory or device scenarios as tested.

## Deployment and rollback

Frontend: existing GitHub Actions workflow builds `dist` with `DEPLOY_TARGET=github-pages`. No Firebase account/deployment is needed. Backend SQL/functions remain separate Supabase releases. Keep feature entitlements off until backend and UI tests pass.

Roll back UI exposure first; preserve organization/audit/business rows. Resolve database defects with forward corrective migrations after validating the recovery point. Never drop populated tenant/inventory tables or reset production. The current unapplied migrations can simply remain unapplied while staging preparation proceeds.

## References consulted

The read-only hosted security advisor reported one warning for disabled leaked-password protection, and seven informational default-deny/no-policy tables used by server-only flows. No broad policies were added to silence those informational notices. Password-protection plan/configuration was not changed. [Password security remediation](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

- [Supabase RLS and security-definer guidance](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase changelog](https://supabase.com/changelog.md), checked 2026-12-03; installed CLI remains pinned at 2.81.3 and no CLI major upgrade was performed.

These references support implementation choices; repository and read-only live schema inspection are the sources for Bareeq-specific findings.
