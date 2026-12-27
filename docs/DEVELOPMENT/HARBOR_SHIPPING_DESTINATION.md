# DJJT-32 — original shipping destination and fulfillment guards

2026-12-27. Base GitHub checkpoint 6476d0e with DJJT-29, DJJT-30 and DJJT-31
already applied. This is development-only, not a live checkout release.

## Marketplace responsibility — user-confirmed

The seller owns the item and is responsible for packaging, carrier selection,
shipping and tracking. Buyer and seller discuss the arrangement in Harbor
Messages. DJJT records the agreement, processes the complete agreed payment
and enforces marketplace rules. DJJT does not supply shipping labels, pay
postage, guarantee delivery, or automatically refund an order. No off-site
shipping payments or direct buyer/seller payment workarounds.

The existing listing choices are retained: Free Shipping (seller pays), Buyer
Pays Shipping, and Local Pickup. At the base, Checkout charged the item price
only, even for Buyer Pays Shipping, and collected billing address rather than
a shipping destination. Local pickup lacks a verified handoff procedure.
Temporary fail-closed choice: only Free Shipping listings (excluding the Local
Pickup category) can start a payable development checkout. US delivery only
for this first implementation, consistent with the existing US/USD Connect
configuration. Do not expose a payable checkout for separately charged
shipping or pickup until those workflows are implemented. This is not a
permanent change to seller policies, listing options or fees.

## Existing systems extended

- The existing atomic listing reservation reads authoritative shipping terms
  and permits only supported shipping. The buyer cannot supply price, shipping
  terms or address to the session creation API. Seller edits/deactivation/
  reactivation are disallowed while reserved; sold listings cannot be
  reactivated. Mutation responses omit reservation credentials.
- Stripe hosted Checkout collects the US destination using
  shipping_address_collection.allowed_countries, separate from billing. Only
  the terms label is added to server-created Stripe metadata; street addresses
  and recipient names are not metadata or URL parameters. No extra shipping
  charge is added in this patch.
- The signed paid-session webhook reads the shipping details from modern
  collected_information.shipping_details or the older shipping_details shape.
  Both are checked for consistency if present; billing and chat addresses
  are never substituted. An explicit supported shipping collection and terms
  marker are required. Store only the recipient and necessary delivery fields,
  not phone/email or extra properties.
- In the same reservation-consuming order insert, store the original immutable
  (by application APIs) JSON snapshot, source STRIPE_CHECKOUT, and shipping
  terms. Missing/malformed, conflicting or legacy evidence still records the
  paid order rather than abandoning the payment; mark DESTINATION_REVIEW and
  sellerTransferStatus ON_HOLD. Existing orders are not backfilled from billing
  or inferred addresses. Buyer reporting remains available for untransferred
  paid orders already on hold.
- Registered or guest buyer can see the snapshot only through the authorized
  existing receipt. It is not copied into localStorage receipt history.
  Seller history lists a boolean only. Exact seller destination lookup requires
  authenticated ownership, paid/unheld AWAITING_SHIPMENT, no transfer and
  trusted source. Display is opt-in, no-store and unmounted after shipment.
  Guard the existing Mark Shipped write against incomplete destinations,
  unresolved buyer reports, holds, and in-progress/recorded transfers.
- Admin review queue does not list street addresses. Exact order lookup reveals
  a trusted original destination only to a Harbor-admin identity. Missing
  destinations appear as blocked review cases. A carrier proof must match the
  original address before delivery can be recorded; the guarded write requires
  trusted stored destination. Previously audited delivery records remain
  available for review. No automatic address correction, evidence resolution,
  delivery verification, or payout. All existing DJJT-31 inspection and hold
  conditions remain.

## Important limits and next steps

No public launch until separately paid shipping, local pickup, destination
corrections, legacy/destination hold resolution, refund/dispute handling,
payment-method/async payment handling and seller settlement are verified.
Next milestone: an authenticated buyer/seller shipping offer/acceptance
associated with the existing Harbor conversation, with fixed agreed shipping
price and expiry, reserved listing/version, immutable payment snapshot, and
full payment collected through the existing Stripe path. Clarify fees/tax on
shipping before implementing. Local pickup needs a distinct verified exchange
rather than fabricated carrier tracking. Never transfer on the basis of
an address or seller claim alone.

The snapshot is application-protected private data in Neon (not separately
application-encrypted). No live migration has been run. Before release, verify
production role/access controls, retention/deletion and backup policy, storage
encryption and operational handling of personal addresses; do not put them
in logs, analytics, screenshots, email, URLs, public listing data or outside
messages. Sellers must not reuse addresses beyond fulfillment and relevant
recordkeeping. No postal/carrier address validation service is integrated:
format checks are not proof of deliverability. Carrier-review attestations
remain manual, not an automated carrier integration.

## Verification

Apply DJJT-29, 30, 31 and then this patch in that order; apply its additive
migration only in a disposable development database, after pausing and
reconciling any in-flight sandbox checkout. No live services or credentials
were used to produce the patch. Run Node 24 offline tests:

```powershell
node --test tests/harbor-delivery-review.test.mjs tests/harbor-order-access.test.mjs tests/harbor-message-protection.test.mjs tests/harbor-inquiry-route.test.mjs tests/founding-crew.test.mjs tests/listing-photo-upload.test.mjs
```

Route stubs verify input handling, generated SQL and authorization paths, not
actual Postgres constraints/concurrency or Stripe behavior. A real disposable
database + Stripe sandbox test must demonstrate current webhook object shape,
address collection, cancellation/retry, buyer and seller authorization, hold
handling, listing edits during reservation, and seller/admin phone layouts.
Full Next.js build/typecheck, mobile browser validation and real DB tests
remain outstanding. Do not deploy or change payment enablement.

Stripe references reviewed: Checkout Session object and physical address
collection (https://docs.stripe.com/api/checkout/sessions/object and
https://docs.stripe.com/payments/collect-addresses). API version compatibility
must still be tested against the configured sandbox event endpoint.
