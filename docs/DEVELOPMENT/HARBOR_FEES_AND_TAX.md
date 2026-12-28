# Public fee schedule and tax readiness — 2026-12-27

The owner confirmed a public price schedule accessible without an account. The homepage, its desktop/mobile navigation, registration, checkout, membership, Seller Chest, seller rules, terms and shared site footer link to the public /harbor-fees page. The shared schedule derives membership and commission rates directly from developer constants. No redesign or new fee is authorized.

Confirmed rates: $3 USD/month per registered account (buyers and sellers share one membership); guest browsing and purchases require no membership; permanent 8% Founding Crew commission for the lifetime of DJJT with the existing 90-day enrollment window, 10% standard for other sellers, no cap, on item price plus agreed buyer-paid shipping. Government tax is distinct and not part of the commission base or seller proceeds. Membership is also distinct and may itself be taxable depending on the applicable rules. No extra payment-processor surcharge has been approved. No changes to historical orders.

## Tax is a launch requirement, not a guessed percentage

eBay's applicable marketplace-facilitator tax collection is the reference, not a tax threshold, license, or calculation we can copy. Stripe Tax can help with calculations, registration and reports, but registration, filing and remittance responsibilities must be determined and fulfilled. DJJT's entity/business location, physical and economic nexus, marketplace facilitator classification, shipping and local-pickup tax rules, all US destination jurisdictions, and the separate $3 subscription's tax treatment must be reviewed with a qualified tax professional before live sales. Arizona may impose TPT (not identical to ordinary sales tax); use current authoritative state-specific guidance. Direct product sales/Printify and marketplace third-party sales may have different responsibilities.

At the time of this fee/tax patch, checkout was test-only and included shipping only. DJJT-34 adds accepted-quote shipping in test mode; the tax gate remains. This fee/tax patch makes new live marketplace Checkout sessions fail closed with TAX_CONFIGURATION_PENDING, including a valid live credential and the existing enable flag. It does not change production configuration, alter live payments, or block previous order access/webhooks, dispute handling, or seller fulfillment. The tax-specific lock may be removed only after the tax workflow is implemented, tested and separately authorized. No tax collection, tax rates, registration, tax billing or remittance settings are changed.

## Implementation sequence before live

1. Inventory applicable tax obligations and registrations; use Stripe Tax/Connect in a disposable test environment to verify platform liability and actual costs. Stripe's tax calculation/registration/filing services can have separate costs. Estimate the net margin of the 8% and 10% rates including payment processing on the complete buyer charge, including tax, and separate subscription billing/processing and tax costs.
2. Build on the accepted shipping quote and verified destination. Calculate tax using the authorized platform/seller liability, correct product tax code, shipping taxation, destination and any properly documented exemption. Do not trust client tax input or use arbitrary fixed rates. Apply the right separate tax treatment to membership invoices.
3. Store immutable item, agreed shipping, seller commission rate and cents, tax amount, gross buyer total, seller proceeds and tax transaction references; webhook validation must reconcile trusted Stripe totals and charge records, and hold on mismatch. Tax collected is separate from seller proceeds and Harbor revenue. Do not recalculate historical transactions during a later rate change. Use the pure integer-cent getHarborSaleBreakdown helper for the split; it does not calculate the legal tax rate.
4. Record tax by jurisdiction, reconciliation, refunded/canceled transactions and adjustments; remit applicable amounts and preserve required records. Add verified seller receipts and buyer receipts with item, shipping, tax, commission (seller-facing), proceeds (seller-facing) and total shown separately. No tax leakage in seller transfers, dispute releases or refunds. Existing seller transfer engine remains unfinished.
5. Verify guest/member checkout, tax-inclusive/exclusive amounts, tax-free and taxable examples, shipping/pickup, refunds and disputes, memberships and renewal, tax reporting, mobile view, and preserve all existing access/safety workflows before approval. Tax never authorizes a live charge on its own.

Authoritative starting points:
- https://www.ebay.com/help/writing/fees-credits-invoices/taxes-import-charges?id=4121
- https://docs.stripe.com/tax/registering
- https://docs.stripe.com/tax/filing
- https://azdor.gov/business/transaction-privilege-tax/retail-sales-subject-tpt/out-state-sellers/filing-requirements
