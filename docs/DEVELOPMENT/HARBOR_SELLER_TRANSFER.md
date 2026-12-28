# DJJT-35 — manual local test seller transfers (recovered checkpoint)

Recovered December 27, 2026. Original DJJT-35 scratch source was unavailable;
this is a reconstruction of that checkpoint only. Base: recovered 6476d0e
source plus saved DJJT-29, 30, 31, 32, commission, membership, public-fee/tax,
33 and 34 patches, in that order. Do not apply to a different baseline without
checking the patch. Historical references: 3d243f6, 1113cb7, ee1f1b6, a29b747.
No changes to fee rules or existing checkout, shipping, delivery or buyer holds.

## Intent
- Sellers ship their own items; no marketplace shipping labels or guarantee.
- Use only already-recorded seller proceeds, never recompute at today's rate.
- Only paid, verified delivered, supported shipping orders after the existing
  72-hour inspection, without a buyer problem or previous transfer, can be claimed.
- Existing 8% lifetime Founding Crew / 10% standard, uncapped, item+shipping fee logic
  remains untouched. Do not subtract Stripe fees again from historical proceeds.
- One explicitly confirmed administrator-initiated test transfer; no automation.
- A Stripe transfer to a connected balance is NOT a bank payout.

## Safety
The POST endpoint requires the existing Clerk admin allowlist, same-origin JSON,
explicit confirmation, exact amount, ENABLE_TEST_SELLER_TRANSFERS=true,
ENABLE_MARKETPLACE_PAYMENTS=true, STRIPE_EXPECTED_MODE=test, a test key, Node
development/test, no Vercel deployment and no payment maintenance mode. Leave
these flags disabled. Use only a disposable Neon database and Stripe sandbox
after explicit approval; never use a production database even with a test key.
The new attempt table is required before using the route; do not migrate live.

The server matches the recorded session, payment intent, charge, seller account,
metadata and shipping split. It requires card payment, no refunds, disputes,
review or prior transfer in the group, active recipient capability, an available
USD charge balance transaction and sufficient net and available platform funds.
Check again after the atomic claim. The order/attempt CTEs lock the order and
persist a unique attempt, source charge and group, and gate dispatch once.
A single Stripe create uses the original source charge and group plus stable
attempt idempotency key, with automatic SDK retries disabled. Success is recorded
only for an exact, non-reversed response. Errors after claim remain held or
RELEASING; no reset, no second dispatch. A lost claim response can leave a
durable claim without immediate review status. An attempt with no dispatch marker
needs manual investigation and has no retry path. Reconciliation is explicit,
read-only at Stripe, using a single exactly matching transfer in the original
group; a fresh releasing attempt is protected for 15 minutes. No match,
multiple matches, mismatched or reversed transfer cannot be marked successful.
Admin queue omits addresses, buyer identity and connected account identifiers.

## Remaining launch blockers (not implemented by this patch)
Real PostgreSQL migration/concurrency tests, TypeScript/build, responsive
browser verification and Stripe sandbox integration are pending. Mock tests
validate control flow and SQL predicates, not actual DB execution or Stripe API
compatibility. No live payment, migration, deployment, or push performed.
Stripe can change a payment after the last verification, so this is not a
production settlement system. Refund/dispute event ingestion, transfer reversal,
authorized exception/hold resolution and financial reconciliation policies must
be completed and validated before any live release. Do not call it escrow.
See Stripe docs:
- https://docs.stripe.com/connect/separate-charges-and-transfers
- https://docs.stripe.com/api/transfers/create
- https://docs.stripe.com/api/idempotent_requests
- https://docs.stripe.com/api/balance_transactions
- https://docs.stripe.com/api/v2/core/accounts
