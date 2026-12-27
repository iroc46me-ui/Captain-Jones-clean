# DJJT-31 — manual delivery verification and 72-hour inspection

2026-12-27. Built on GitHub checkpoint 6476d0ea25ef921c628e24f6b2f76c5994e4323d
with DJJT-29 and DJJT-30 applied first. Preserve the existing seller shipping
workflow, buyer problem hold, guest receipt authorization and Order model.

## Policy recovered and retained

- Seller supplies their own carrier and tracking; DJJT does not supply shipping
  labels or guarantee delivery, item condition, authenticity or refunds.
- Verified delivery is the prerequisite for the 72-hour buyer inspection
  period. Seller tracking, buyer silence, and mere passage of time are not
  sufficient evidence.
- Problems reported by buyers must keep seller release on hold until resolved.
  Feedback, future sanctions and dispute adjudication are separate processes.
- No lifetime commission promise, fee change or transfer is introduced here.

## Implementation and review process

- Existing Harbor admin allowlist protects both the page
  (/admin/order-delivery, linked from /admin/seller-applications) and its API.
  Every write also requires a same-origin JSON request.
- The queue lists paid, shipped, untransferred orders awaiting verified delivery.
  Exact order-ID lookup can also retrieve a previously recorded audit.
  Reviewer must independently inspect official carrier evidence and match that
  evidence to the original agreed destination using a trustworthy order/Harbor
  record. Both distinct confirmations and nonempty evidence references are
  required. Store reference identifiers only, not addresses, access links or
  tokens. Carrier and destination evidence are not public.
- Actual carrier delivery timestamp must be explicit UTC, not a guessed date.
  The conditional database write also rejects dates before the recorded
  shipment, dates in the future, stale tracking, already-verified orders,
  non-paid orders, and orders with existing transfers or transfer in progress.
  It records the authenticated reviewer's Clerk ID and the database's UTC
  verification timestamp. One successful verification starts the inspection.
- Conservative timing choice for review: use the database verification time
  plus 72 hours, rather than retroactively consuming inspection time between
  physical delivery and later verification. The actual carrier delivery
  timestamp is stored separately. If the carrier's exact timestamp predates the
  seller's recorded shipment, do not fabricate a timestamp: investigate first.
- The seller's transfer status and buyer problem flag are never cleared by
  verification. An existing ON_HOLD order remains held. Identical or concurrent
  review retries must not restart inspection. Existing unaudited delivery
  dates are not treated as verified; they require separate reconciliation.
- Buyer receipt, Locker purchase history and Seller Chest show the verified
  deadline. The authenticated problem reporting path is still available until
  the separate settlement system claims/releases the order; the expiry shown
  here does not itself cause release or reject a report.

## Known gaps — do not enable live payments yet

This is a **manual** evidence recording process, not an integrated carrier
verification service. The application trusts the authorized reviewer's explicit
attestation; it cannot independently validate external carrier evidence or
proof of the original destination. The existing checkout captures billing
address, not a reliable agreed delivery address. If a trustworthy destination
record is absent, leave the order unverified. A dedicated shipping destination
and local-pickup handoff workflow must be designed and verified before public
launch. No new shipping address is captured or exposed by this patch. Before
automating verification, integrate an approved carrier evidence source,
authenticate its callbacks, and reconcile corrections, reused tracking and
returns. The manual process is not an escrow service, payment guarantee or
refund policy.

An inspection deadline alone must NEVER release funds. The eventual worker must
require audited verified delivery and expired inspection, atomically claim only
eligible orders, exclude any unresolved buyer reports, verify actual Stripe
payment/refund/dispute state and connected account readiness, and reconcile
stable idempotent transfer attempts. Evidence/hold resolution and guest recovery
still require implementation.

## Integration and validation

Development only. Apply DJJT-29 and DJJT-30 before this patch, then apply its
additive migration in an isolated development database before running the
updated code. Do not apply migrations to live/shared Neon, enable payment
switches, or deploy/push without an explicit release decision. Test the
combined patches in an actual disposable database with simultaneous review and
problem-report requests, date/timezone boundaries, legacy orders, guest and
registered receipts, and real authentication; check phone and desktop layouts
and the Next.js build. The new offline tests stub Clerk and Neon, inspect
parameterized SQL guards and exercise validation and receipt responses. They
are not proof of actual database concurrency, build compatibility, or carrier
delivery. No live Stripe or Neon access was used.

Run:
```powershell
node --test tests/harbor-delivery-review.test.mjs tests/harbor-order-access.test.mjs tests/harbor-message-protection.test.mjs tests/harbor-inquiry-route.test.mjs tests/founding-crew.test.mjs tests/listing-photo-upload.test.mjs
```

References reviewed for authorization and conditional update design:
- https://clerk.com/docs/guides/secure/authorization-checks
- https://www.postgresql.org/docs/current/transaction-iso.html
