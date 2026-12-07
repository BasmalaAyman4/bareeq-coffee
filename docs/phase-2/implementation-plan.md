# Phase 2 implementation and migration plan

Status: audit completed against repository and read-only production metadata on 2026-12-03; incremental implementation in progress. This is not a production release checklist marked complete.

## Evidence and compatibility

- Existing frontend is React 19, strict TypeScript, a custom esbuild-wasm/static prerender pipeline (not Vite), Zustand cart, TanStack Query. Preserve this build.
- GitHub Pages workflow is the active deployment. Owner explicitly chose to retire Firebase on 2026-12-03. Future custom-domain setup is separate from database deployment.
- Supabase production metadata has 19 public business tables with RLS, two branches, no organization, recipe or inventory tables. No customer/order rows or credentials were exported for this audit.
- Local migration timestamps and hosted migration timestamps differ. Production includes eight tracked migrations, local history ten. In particular the latest local counter-card migration is not present in hosted history; deployed orders do not have the local `paid_at` field. Reconcile definition hashes and history on staging before any `db push`; do not repair history merely to silence the CLI.
- Existing catalog read policies are globally public. Existing staff roles are global. Legacy Edge Functions use service-role SQL, validate sessions and roles, but not tenant membership. The worker selects notification recipients globally by role. These are single-business interfaces, NOT ready for onboarding a second operational tenant.
- Existing public product IDs/slugs/category names are globally unique. Maintain IDs and order snapshots; tenant-aware uniqueness and public catalog routing require a separate tested migration.
- Existing orders query downloads the newest 500 joined orders and polls every 15 seconds. Replace with server-side active queue/history pagination and scoped Realtime in the order integration phase, not an unbounded historical download.
- Private receipts bucket has a 2 MB limit and image MIME restrictions. Public menu images are a separate bucket. Both receipt cleanup and notification retry are already scheduled; preserve their records and timings.

## Safe delivery sequence

1. Add organization, settings, memberships, branch access, permission and entitlement foundation. New operations validate live Auth sessions and server-owned membership. Backfill existing Bareeq branches/staff without modifying order IDs or financial history. Legacy operational modules remain explicitly single-business until migrated; do not present foundation as complete tenant isolation of legacy commerce.
2. Test foundation with an isolated PostgreSQL-compatible local database, including revoked sessions, role tampering, cross-organization/branch references, and default-deny policies. Record staging-only tests still required. Production schema changes are gated on reconciliation and a verified backup/restore plan.
3. Add inventory items/units, vendor associations, immutable ledger/balances, purchase receipts and weighted-average cost. Every stock-changing RPC is atomic, idempotent and locks balances in stable item order. Build Founder forms only on tested operations.
4. Add immutable recipe versions and modifier rules, snapshot requirements at actionable order acceptance, reserve on acceptance and consume on preparation. Migrate all legacy order/catalog/payment/notification authorization and scoped references together before enabling a second tenant. Keep the existing InstaPay review and notification outbox behavior.
5. Add counts, waste, transfers and expenses. Count each line against a recorded cutoff; apply measured variance to current balance rather than overwriting intervening receipts/sales. Schedule counts idempotently per organization/branch/local period.
6. Add cost and profitability reports and exports using historical snapshots. Validate totals against ledger and payment transactions. No complete accounting or automated subscription billing in this phase.
7. Run staging end-to-end/adversarial/concurrency suites and device regression, then deploy database/functions before the frontend. Do not publish partially working modules.

## Architecture and entity boundaries

```mermaid
flowchart LR
  Website[Existing website] --> API[Validated order API]
  Cashier[Existing cashier] --> API
  Founder[Existing Founder dashboard] --> RPC[Permission checked transactions]
  Auth[Supabase Auth and live sessions] --> RPC
  Org[Organization membership and branch grants] --> RPC
  RPC --> Ledger[Immutable inventory ledger and balances]
  RPC --> Procurement[Vendors and purchase receiving]
  API --> Order[Authoritative order and payment transaction]
  Order --> Recipe[Versioned recipe requirements]
  Recipe --> Ledger
  Ledger --> Costs[Immutable consumption costs]
  Order --> Outbox[Committed notification outbox]
  Outbox --> Push[Existing worker and PWA]
  Costs --> Reports[Database aggregates and exports]
```

```mermaid
erDiagram
  ORGANIZATIONS ||--|| ORGANIZATION_SETTINGS : configures
  ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERSHIPS : authorizes
  ORGANIZATIONS ||--o{ ORGANIZATION_BRANCHES : owns
  ORGANIZATION_MEMBERSHIPS ||--o{ MEMBERSHIP_BRANCHES : restricts
  ORGANIZATION_BRANCHES ||--o{ MEMBERSHIP_BRANCHES : grants
  ORGANIZATIONS ||--o{ FEATURE_ENTITLEMENTS : enables
  ORGANIZATIONS ||--o{ INVENTORY_ITEMS : planned
  INVENTORY_ITEMS ||--o{ VENDOR_ITEMS : planned
  VENDORS ||--o{ VENDOR_ITEMS : planned
  PURCHASES ||--o{ PURCHASE_RECEIPTS : planned
  PURCHASE_RECEIPTS ||--o{ STOCK_MOVEMENTS : planned
  INVENTORY_ITEMS ||--o{ STOCK_BALANCES : planned
  RECIPE_VERSIONS ||--o{ RECIPE_INGREDIENTS : planned
  ORDERS ||--o{ ORDER_CONSUMPTION_RECORDS : planned
  ORDER_CONSUMPTION_RECORDS ||--o{ STOCK_MOVEMENTS : planned
```

## Final inventory lifecycle design (planned, not yet wired)

- Cart, receipt upload, pending/rejected/expired InstaPay: no deduction or unlimited unpaid reservation.
- Cash website actionable order / accepted InstaPay: snapshot current recipe version; reserve once if configured. Strict shortage blocks actionable acceptance atomically; payment verification must return a clear stock decision, never falsely notify Cashier.
- Preparing: convert reservation into consumption and immutable item cost once. Ready/completed: no second deduction.
- Existing counter create immediately completes a collected sale: consume in that same transaction after item snapshots exist. Current counter fulfillment is `counter`; do not pretend dine-in selection already exists.
- Cancellation before preparing releases reservation; after preparing retains consumption and classifies waste, without deducting twice. Refund does not restore ingredients. Saleable returns require an explicit approved restocking transaction.
- Item-level preparation requires item quantities/state; current whole-order transitions alone cannot implement partial preparation correctly.
- Record missing recipe coverage as unknown cost, not zero. Require explicit non-stock-tracked product configuration before enabling stock enforcement.

## Cost and conversion rules (planned)

Use PostgreSQL numeric quantities in base units (g, ml, piece) and decimal minor-unit costs; reject NaN, infinities, nonpositive factors and incompatible dimensions. Pack conversions belong to an item/vendor, not a universal carton. Receiving stores conversion and cost snapshots, applies discounts/taxes/freight allocation once and updates weighted-average cost under the balance lock. Consumption snapshots survive recipe, name and price edits. Report collected money, recognized net sales, COGS, gross profit, waste and operating expenses separately; never count purchase spend again as an operating expense.

## Founder UI and permissions

Preserve mobile bottom navigation. Group inventory/management destinations under an Inventory/More entry rather than putting fifteen buttons in the bottom bar. Reuse Dialog, Field, Input, Select, Table, status badges, language provider and TanStack Query. Every new query key includes user, organization and branch; clear sensitive caches on identity change.

Owner: organization settings, membership administration, reporting and all inventory operations. Manager: operational inventory and reports but no ownership/subscription changes. Inventory manager: items/vendors/receiving/count entry/waste, no financial sales report or count approval by default. Cashier/kitchen: operational order/availability permissions only; no raw stock cost, suppliers, adjustments or payment verification. Feature entitlements are server-owned, never inferred from role or a local switch. A later platform administrator gets no implicit customer data access.

## Release and recovery gates

Do not run legacy seed SQL or database reset on production. Reconcile migration versions/definitions in a staging copy and take a recoverable database backup before backfill. Compare row counts, foreign-key validity and financial sums before/after. Keep existing endpoints available throughout expand/migrate/contract. First roll back the new frontend/feature activation if a defect appears; preserve new records and use forward corrective migrations. Dropping populated inventory/tenant tables is not a rollback strategy.

A second business must not be activated until legacy menu/order/payment/report/storage and push recipient paths are organization-scoped and independently adversarially tested. Subscription billing/onboarding is deliberately deferred. Verify backup retention, staging availability, Cron and resource limits on the actual paid/free plan; no promise of indefinitely free production.

## Verification coverage required before release

Foundation: live session and membership checks; inactive/revoked users; counterfeit role metadata; cross-tenant and cross-branch reads/writes/FKs; permission and entitlement escalation; configuration audit and optimistic version conflicts.
Inventory/procurement: units, vendor filtering, partial/full/duplicate receiving, returns, ledger reconciliation, weighted average, atomic rollback, parallel shortage/receive/adjust transactions.
Recipes/orders: sizes, replacements, additive modifiers, packaging, aggregated quantities, recipe changes mid-order, missing recipes, every order source/payment state, duplicate acceptance/preparation, cancellations/refunds and immutable costs.
Counts/reports: count cutoff with concurrent sales/receipts, duplicate approvals/schedules, timezone boundaries, CSV injection safety, matching export totals and no double-counting expenses.
Regression: menu/animations/cart/checkout, InstaPay verification, Cashier queue/sound/badge, auth refresh, receipt print, PWA permission denial/reconnect, GitHub Pages deep routes and future domain scope.

All unexecuted scenarios remain pending; unit tests are not substitutes for concurrent PostgreSQL sessions, hosted RLS/PostgREST, browser workflows or a locked iPhone PWA.
