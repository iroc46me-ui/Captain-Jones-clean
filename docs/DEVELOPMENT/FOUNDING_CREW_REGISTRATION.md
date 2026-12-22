# Seller registration and Founding Crew — development only

This patch is based on 4e6b568. Keep ENABLE_MARKETPLACE_PAYMENTS unset/false. No launch date is set by this patch.

- Applications require Clerk authentication; one per user, stored on the server. Pending/rejected applications cannot publish because existing listing/upload APIs require an approved Seller row.
- Manual review is at /admin/seller-applications. Set server-only HARBOR_ADMIN_CLERK_USER_IDS to the authorized Clerk user ID(s), comma-separated, in a **test/preview** environment. Missing configuration denies all reviews. Do not use a NEXT_PUBLIC variable.
- Approval creates the Seller record and records eligibility in a single statement. Approval date is the seller's registration date. Prelaunch approvals receive recognition but no fee dates until launch. Rejections do not create a seller.
- After launch, approved sellers within 90 days receive 3% from approval for 3 calendar months (UTC), ending at the exclusive end timestamp. Permanent recognition remains. No payouts or payment settings are changed.
- Before deploying any code in a test environment, inspect migration status, use a disposable test database or branch, apply the pending migrations there, and verify schema. Do not apply migrations to production until explicitly authorized. Existing manually provisioned Seller rows should be reviewed before launch.
- At official launch, a separately authorized transaction must set HarborProgram.launchAt once and initialize fee dates of prelaunch founding sellers. Do not set launchAt during development. For existing manually provisioned user-linked sellers, explicitly decide which are real approved sellers vs test records before assigning recognition. The launch action is deliberately not exposed to the web app.
- Test with separate Clerk accounts: anonymous application blocked; ordinary user cannot read or review others; signed-in applicant submits once; pending cannot publish; only administrator approves/rejects; approved user opens Seller Chest; rejected user cannot upload; retries do not create duplicates; discount dates only begin at or after official launch; verify phone and desktop.
- New approved seller Stripe onboarding and public Crew's Nest directory must be cross-referenced before launch; currently parts of those flows use a static seller catalog. Do not enable live payments.
