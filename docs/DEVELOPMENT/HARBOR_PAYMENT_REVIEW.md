# DJJT-36 — refunds, disputes and administrative payment-hold review

Built on the exact saved DJJT-35 patch (SHA-256 bf659d36d8dbd1c6b138488406f0b1a88e5c5d50aea6f54ec95282763b6278a4)
and its cumulative DJJT-29–34 baseline. No deployment, real payment, database migration,
Stripe request, or remote repository change performed.

## Scope and rules

- No buyer guarantee, shipping labels, or automatic refunds. Existing fee schedule,
  membership, shipping agreements, guest access, checkout, 72-hour inspection and
  original seller proceeds remain unchanged.
- Signed platform snapshot events for charge refunds, refund lifecycle and dispute
  lifecycle are recorded as immutable risk notifications. Event ID deduplicates
  replay; a charge lookup ties the event to its original test PaymentIntent.
  Never use the event's status to release money. The event ledger has no order FK:
  an event received before checkout finalization is retained and checked by order
  creation, seller address access, shipment update, and both transfer claim and dispatch.
  Existing transferred or releasing states are preserved as facts, not erased.
  Count unmatched events for admin follow-up (may be non-marketplace payments).
- Admin review requires Clerk allowlist, same-origin JSON, explicit test
  confirmation, exact original amount, and a written reason. Full refunds only,
  only before any seller transfer attempt, and with no existing Stripe/local
  risk, refunds, disputes, review or transfers in the original charge/group.
  Check original Checkout session, intent, charge, USD/card amounts, metadata and
  available platform balance; repeat immediately after durable claim.
- One immutable refund attempt per order/intent/source charge. Claim and dispatch
  update the same order row that DJJT-35 uses; each checks the other attempt table.
  Once claimed, it never returns to pending, even on pre-dispatch failure.
  Use a stable idempotency key and disable SDK automatic retries. Only a matching
  succeeded full refund marks order REFUNDED; pending, failed, canceled, ambiguous
  or DB failure remains non-retryable. A refund never reactivates a sold listing.
  After 15 minutes, reconcile a dispatched attempt by reading Stripe, never
  creating another refund. Exact matching single refund required; success is
  terminal. Initial/reconciliation result is audited alongside the attempt.
- Buyer hold clearance is deliberately limited to an identified original report,
  verified delivery, expired inspection, original Stripe payment with no risk,
  no refund and no transfer attempt. Archive the report and admin decision in
  the same CTE as clearing it. Returns to PENDING, not payment release; buyer
  can report another problem. Receipt acknowledges a prior review.
- Record a final dispute outcome (won, lost, warning_closed) only from the
  original Stripe charge's exact single dispute. Append admin reason and outcome;
  keep or establish a payment hold and never release, issue a refund, submit
  evidence, accept a dispute, or reverse a transfer via this action.
- Disputes, external refunds (including partial), post-transfer refunds, transfer
  reversals and uncertain/non-dispatched attempts require manual financial
  reconciliation. This is intentional: no automatic refund after seller transfer
  and no assumption that a connected seller balance can cover a reversal.
  Closed/won disputes do not automatically clear the immutable risk ledger; a
  separately approved financial adjudication workflow is still necessary.

## Local validation and operational safety

Leave ENABLE_TEST_PAYMENT_REVIEW disabled. In a future authorized disposable
Neon database + Stripe sandbox, set ENABLE_TEST_PAYMENT_REVIEW=true,
STRIPE_EXPECTED_MODE=test, STRIPE_SECRET_KEY to a test key, NODE_ENV=development
or test; no Vercel deployment. Financial admin actions also require existing
ENABLE_MARKETPLACE_PAYMENTS=true and maintenance mode off. Risk event ingestion
is allowed during payment maintenance to retain evidence. Use the existing signed
webhook; configure the test platform snapshot events in Stripe only after approval.
The new branch rejects risk events outside that configuration, including live
events; do not deploy to production. Never connect a production DB to these flags.
Schema/migration is a source artifact only; apply only after explicit authorization.

Tests use stubbed Stripe, Neon and Clerk. SQL predicates do not demonstrate
real database concurrency. Stripe calls and DB writes are not a distributed
transaction: a provider event can arrive after dispatch. Late risk still holds
future actions, but cannot retroactively undo an already-issued refund/transfer.
External chargebacks can debit the platform; processing/dispute fees and losses
are not eliminated by software. Real PostgreSQL migration/race/CTE validation,
full installed-dependency tests, TypeScript/build, mobile and Stripe sandbox
integration, operational loss reserve and tax/refund/chargeback rules remain
launch blockers. No live payment actions or live database migration permitted.

## Stripe documentation cross-reference

Reviewed December 27, 2026:
- https://docs.stripe.com/connect/separate-charges-and-transfers.md?platform=web&integration=checkout&ui=stripe-hosted
- https://docs.stripe.com/api/refunds/create
- https://docs.stripe.com/api/transfer_reversals/create
- https://docs.stripe.com/disputes/how-disputes-work
- https://docs.stripe.com/webhooks
- https://docs.stripe.com/api/idempotent_requests

Separate-charge refunds debit the platform; transfers are independent. A
reversal is a distinct operation and can fail for insufficient connected balance.
Dispute handling is distinct from ordinary refunds. Webhooks can repeat or
arrive out of order, so do not infer a cleared hold from a later delivered event.
