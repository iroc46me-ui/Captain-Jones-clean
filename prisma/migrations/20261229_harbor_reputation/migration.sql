-- DJJT-51: Two-way Harbor Reputation.
-- NULL = not rated, TRUE = positive, FALSE = negative.

ALTER TABLE "Order"
ADD COLUMN "buyerFeedback" BOOLEAN,
ADD COLUMN "buyerFeedbackAt" TIMESTAMP(3),
ADD COLUMN "sellerFeedback" BOOLEAN,
ADD COLUMN "sellerFeedbackAt" TIMESTAMP(3),

ADD CONSTRAINT "Order_buyer_feedback_consistency"
CHECK (
  ("buyerFeedback" IS NULL) =
  ("buyerFeedbackAt" IS NULL)
),

ADD CONSTRAINT "Order_seller_feedback_consistency"
CHECK (
  ("sellerFeedback" IS NULL) =
  ("sellerFeedbackAt" IS NULL)
);