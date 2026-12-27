# DJJT-30 — authenticated order access and buyer problem holds
Checkpoint 2026-12-27; base 6476d0ea25ef921c628e24f6b2f76c5994e4323d.
Extends existing guest checkout, signed payment webhook, Order fields,
checkout confirmation, Captain's Locker, and Seller Chest. Separate from
DJJT-29 message protection; both patches can be applied to this base.

## Changes
- A session ID is a locator, not authorization. Registered receipts require
  the purchasing Clerk identity. Guest receipts require the matching random
  credential; a host-only HttpOnly, SameSite=Lax receipt cookie lasts 180 days
  and is scoped to the receipt API. Secure on HTTPS/production. No secrets
  are inserted into URLs. Guest checkout must return to the same origin.
- The existing guest cancellation credential is reused and remains available
  to the current checkout tab temporarily via the existing sessionStorage
  mechanism. Successful order recording removes it using the session-to-
  reservation mapping. The receipt cookie remains. The existing temporary
  client-readable credential is not an XSS defence.
- The signed webhook copies the reservation hash into Order in the same
  transaction that consumes the reservation. An old reservation cannot
  authorize a changed one. Existing registered checkout is unchanged.
- Receipt reads check the authorized order or reservation in one SQL snapshot;
  recorded orders use database state, pending reservations can check Stripe
  payment state without creating an order. No public fee split or private
  contact details are returned. Browser-saved receipts are not authorization.
- Authorized buyers can enter a 10–1000 character problem report while the
  payment is PAID and a transfer is still PENDING. A single conditional SQL
  update records the first timestamp and explanation, sets the existing
  sellerTransferStatus to ON_HOLD, and preserves the first report on retries.
  A report cannot be added after a transfer is recorded. Seller Chest shows
  flagged orders even after shipping. Explanations stay private to the buyer
  until the admin review system is implemented. No automatic penalty, refund,
  guarantee, transfer, or release is implemented.
- The current sandbox label is shown only for test-mode receipts.

## Apply and verify in development only
This patch includes an additive Prisma migration for guestOrderTokenHash and
buyerProblemDetails on Order. Test against an isolated development database
and Stripe sandbox before deployment. Apply the migration in the isolated
environment before enabling the new code. Do not run a migration or deploy
against live/shared Neon, and do not change payment enablement, Stripe mode,
fees, webhook settings or Vercel settings. Pause/reconcile any in-flight test
checkout before integration. Validate the production build and phone/desktop
receipt pages when dependencies and isolated services are available.

```powershell
node --test tests/harbor-order-access.test.mjs
```
Offline route tests use stubbed Clerk, Neon and Stripe and verify generated
query predicates, not actual database execution/concurrency. No live services
were contacted by these tests. Run existing payment, reservation and other
regression tests on an isolated copy before release.

## Boundaries and next steps
- Existing guest orders have no durable order credential; never backfill
  from a session ID or buyer email alone. Lost/expired/deleted cookies and
  prior guest purchases need a separately verified account/recovery path.
  No recovery email or claim-by-email workflow is implemented. Cookie lifetime
  and same-browser access are implementation choices for review.
- Review queue for authenticated administrators, evidence handling and a
  documented resolution/appeal path remain to be implemented. Seller-facing
  flag does not disclose the private report text, and the existing Rough Seas
  feature-feedback form is not repurposed for financial disputes.
- No seller transfer engine exists at the base checkpoint. ON_HOLD and the
  problem timestamp are blocking signals, not an assertion funds have been
  reserved by Stripe. Any future transfer worker must atomically claim only
  eligible PENDING orders and check the report flag again, verify actual Stripe
  payment/refund/dispute state and identity, use verified delivery and the
  inspection window, and use stable Stripe idempotency/reconciliation.
  Do not release based on seller-entered tracking or buyer silence alone.
- Delivery verification, inspection-window start, asynchronous payment
  events or explicit payment-method restriction, refunds/disputes and
  transfer reconciliation must be completed before live payment launch.
  No commission changes or lifetime fee promises in this patch.

References reviewed: Stripe Checkout fulfillment guidance (signed server
events), OWASP IDOR prevention (object ownership), Next.js response cookies.
