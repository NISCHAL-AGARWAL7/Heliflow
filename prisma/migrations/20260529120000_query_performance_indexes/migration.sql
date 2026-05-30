-- Common dashboard/list filters and sort paths.
CREATE INDEX IF NOT EXISTS "RFQ_status_createdAt_idx" ON "RFQ" ("status", "createdAt");
CREATE INDEX IF NOT EXISTS "RFQ_createdBy_status_idx" ON "RFQ" ("createdBy", "status");

CREATE INDEX IF NOT EXISTS "RFQVendor_vendorId_status_idx" ON "RFQVendor" ("vendorId", "status");

CREATE INDEX IF NOT EXISTS "Vendor_status_hasAcceptedInvitation_idx" ON "Vendor" ("status", "hasAcceptedInvitation");
CREATE INDEX IF NOT EXISTS "Vendor_isActive_idx" ON "Vendor" ("isActive");

CREATE INDEX IF NOT EXISTS "Quotation_rfqId_submittedAt_idx" ON "Quotation" ("rfqId", "submittedAt");
CREATE INDEX IF NOT EXISTS "Quotation_status_submittedAt_idx" ON "Quotation" ("status", "submittedAt");
CREATE INDEX IF NOT EXISTS "Quotation_vendorId_submittedAt_idx" ON "Quotation" ("vendorId", "submittedAt");

CREATE INDEX IF NOT EXISTS "PurchaseOrder_status_createdAt_idx" ON "PurchaseOrder" ("status", "createdAt");
CREATE INDEX IF NOT EXISTS "PurchaseOrder_vendorId_status_idx" ON "PurchaseOrder" ("vendorId", "status");
CREATE INDEX IF NOT EXISTS "PurchaseOrder_rfqId_idx" ON "PurchaseOrder" ("rfqId");

CREATE INDEX IF NOT EXISTS "RequestApproval_status_createdAt_idx" ON "RequestApproval" ("status", "createdAt");
CREATE INDEX IF NOT EXISTS "RequestApproval_module_referenceId_idx" ON "RequestApproval" ("module", "referenceId");
CREATE INDEX IF NOT EXISTS "RequestApproval_levelId_status_idx" ON "RequestApproval" ("levelId", "status");

CREATE INDEX IF NOT EXISTS "Notification_userId_isRead_createdAt_idx" ON "Notification" ("userId", "isRead", "createdAt");
CREATE INDEX IF NOT EXISTS "vendor_notifications_vendorId_isRead_createdAt_idx" ON "vendor_notifications" ("vendorId", "isRead", "created_at");

CREATE INDEX IF NOT EXISTS "invoices_status_invoice_date_idx" ON "invoices" ("status", "invoice_date");
CREATE INDEX IF NOT EXISTS "invoices_vendor_id_status_idx" ON "invoices" ("vendor_id", "status");
CREATE INDEX IF NOT EXISTS "invoices_po_id_idx" ON "invoices" ("po_id");
