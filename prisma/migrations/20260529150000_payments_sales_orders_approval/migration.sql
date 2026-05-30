-- Create Payments table for approval-backed payment requests
CREATE TABLE "payments" (
    "id" SERIAL NOT NULL,
    "payment_number" VARCHAR(50) NOT NULL,
    "invoice_id" INTEGER,
    "vendor_id" INTEGER,
    "vendor_name" VARCHAR(200) NOT NULL,
    "invoice_ref" VARCHAR(100),
    "amount" DECIMAL(15,2) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "method" VARCHAR(30) NOT NULL DEFAULT 'NEFT',
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
    "scheduled_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "created_by_id" INTEGER NOT NULL,
    "comments" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payments_payment_number_key" ON "payments"("payment_number");
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status", "created_at");
CREATE INDEX "payments_vendor_id_status_idx" ON "payments"("vendor_id", "status");
CREATE INDEX "payments_invoice_id_idx" ON "payments"("invoice_id");

ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Create Sales Orders table for approval-backed sales order requests
CREATE TABLE "sales_orders" (
    "id" SERIAL NOT NULL,
    "so_number" VARCHAR(50) NOT NULL,
    "customer_name" VARCHAR(200) NOT NULL,
    "customer_email" VARCHAR(200),
    "amount" DECIMAL(15,2) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
    "order_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expected_ship_date" TIMESTAMP(3),
    "created_by_id" INTEGER NOT NULL,
    "comments" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sales_orders_so_number_key" ON "sales_orders"("so_number");
CREATE INDEX "sales_orders_status_order_date_idx" ON "sales_orders"("status", "order_date");
CREATE INDEX "sales_orders_customer_name_idx" ON "sales_orders"("customer_name");

ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
