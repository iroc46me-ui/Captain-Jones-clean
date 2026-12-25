BEGIN;

ALTER TABLE "InquiryMessage"
ADD COLUMN "readAt" TIMESTAMP(3);

UPDATE "InquiryMessage"
SET "readAt" = "createdAt"
WHERE "readAt" IS NULL;

COMMIT;
