# Harbor message protection — checkpoint 2026-12-27

Base: main commit 6476d0ea25ef921c628e24f6b2f76c5994e4323d.
The existing server-side POST and PATCH inquiry filter is extended, not replaced
with a new messaging system.

- Checks direct email addresses (including common written forms), US/Canada
  phone formats, known external payment/social links and explicit outside
  payment/contact invitations. Normal product questions, manufacturer links and
  local pickup coordination after Harbor checkout remain usable.
- New inquiry display names cannot fall back to an account email. Existing
  contact-like buyer names are masked on read; stored records are preserved.
- Existing authorisation, order, notification and payment-monitoring code
  remain unchanged. No schema migration, live payment, or configuration required.
- Tests use the current Node test runner. Inquiry route tests substitute local
  service mocks; no real Clerk, Neon or Stripe calls are made.

## Verification
Run from the project root (Node 24):
```powershell
node --test tests/harbor-message-protection.test.mjs tests/harbor-inquiry-route.test.mjs tests/founding-crew.test.mjs tests/listing-photo-upload.test.mjs
```

## Limitations and continuations
This is a preventative first pass, not a guarantee or an account punishment
system. Numeric part numbers resembling phone numbers can be caught, and
arbitrary links, images, coded references or previously sent messages can
still contain contact details. Existing messages are preserved as evidence.
Listing/profile moderation, repeated violation review, reports and appeals
remain separate work. Do not automatically suspend anyone based on a regex.

The existing Order schema already contains deliveredAt, inspectionEndsAt,
buyerReportedProblemAt, sellerTransferStatus, stripeTransferId and
sellerTransferredAt. At the base checkpoint, payment collection, order
recording, shipping updates and payment health monitoring exist; the seller
release engine is not implemented. Next payment work must build on those fields
and verify durable buyer access (including guest checkout), delivery evidence,
inspection/problem reporting, and idempotent transfer and dispute handling.
Do not enable live money movement or change production configuration during
development. Fee increases and any monthly membership charge are undecided
and are not part of this patch. No lifetime fixed commission promise.
