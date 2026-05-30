-- Additional indexes for list/join paths and N+1 batch lookups.

CREATE INDEX IF NOT EXISTS "users_is_active_idx" ON "users" ("is_active");

CREATE INDEX IF NOT EXISTS "UserRole_userId_idx" ON "UserRole" ("userId");
CREATE INDEX IF NOT EXISTS "UserRole_roleId_idx" ON "UserRole" ("roleId");

CREATE INDEX IF NOT EXISTS "Session_userId_idx" ON "Session" ("userId");

CREATE INDEX IF NOT EXISTS "RFQItem_rfqId_idx" ON "RFQItem" ("rfqId");

CREATE INDEX IF NOT EXISTS "Vendor_createdAt_idx" ON "Vendor" ("createdAt");

CREATE INDEX IF NOT EXISTS "Quotation_vendorId_rfqId_idx" ON "Quotation" ("vendorId", "rfqId");

CREATE INDEX IF NOT EXISTS "QuotationItem_quotationId_idx" ON "QuotationItem" ("quotationId");
CREATE INDEX IF NOT EXISTS "QuotationItem_rfqItemId_idx" ON "QuotationItem" ("rfqItemId");

CREATE INDEX IF NOT EXISTS "ApprovalLevel_module_idx" ON "ApprovalLevel" ("module");

CREATE INDEX IF NOT EXISTS "AuditTrail_createdAt_idx" ON "AuditTrail" ("createdAt");

CREATE INDEX IF NOT EXISTS "vendor_documents_status_uploaded_at_idx" ON "vendor_documents" ("status", "uploaded_at");
