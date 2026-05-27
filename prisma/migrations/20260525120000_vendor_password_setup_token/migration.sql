-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN "password_setup_token" TEXT,
ADD COLUMN "password_setup_token_expires_at" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_password_setup_token_key" ON "Vendor"("password_setup_token");
