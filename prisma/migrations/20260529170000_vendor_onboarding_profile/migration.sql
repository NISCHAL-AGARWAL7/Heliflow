ALTER TABLE "Vendor"
ADD COLUMN "address" VARCHAR(500),
ADD COLUMN "gst_number" VARCHAR(30),
ADD COLUMN "pan_number" VARCHAR(20),
ADD COLUMN "bank_name" VARCHAR(200),
ADD COLUMN "bank_account_number" VARCHAR(60),
ADD COLUMN "bank_ifsc_code" VARCHAR(20),
ADD COLUMN "bank_branch" VARCHAR(200),
ADD COLUMN "onboarding_notes" TEXT;
