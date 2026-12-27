-- Development only. One durable test checkout record per registered User.
-- Never run against production until the independent membership rollout is authorized.
CREATE TABLE "HarborMembership" (
  "userId" TEXT NOT NULL PRIMARY KEY REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "attemptId" TEXT NOT NULL UNIQUE,
  "attemptStartedAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  "priceId" TEXT NOT NULL,
  "origin" TEXT NOT NULL,
  "stripeCheckoutSessionId" TEXT UNIQUE
);
