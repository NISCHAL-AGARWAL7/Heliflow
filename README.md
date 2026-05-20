# 🏗️ Heliflow Backend — Complete Documentation

> **Enterprise-grade Procurement Workflow API** — RFQ → Quotation → PO → GRN → Invoice → Payment

---

## 📌 Overview

Heliflow is a **Procurement Workflow System** backend that handles:

1. **RFQ (Request for Quotation)** — Items ke liye vendors se quotes maangna
2. **Vendor Management** — Vendors ko invite, approve, reject karna
3. **Quotation Evaluation** — Vendors ki quotes compare karke best select karna
4. **Purchase Orders** — Selected vendor ko PO issue karna
5. **Invoice & AP (Accounts Payable)** — Invoices manage karna, 3-way matching
6. **Multi-Level Approval Workflow** — Har document ke liye role-based approval chain
7. **ERP Integration** — SYSPRO, Epicor, Acumatica se sync karna
8. **Real-time Notifications** — SSE (Server-Sent Events) + Email notifications

---

## 🛠️ Tech Stack

| Component | Technology |
|---|---|
| Runtime | Node.js + TypeScript |
| Framework | Express.js |
| Database | PostgreSQL (Neon hosted) |
| ORM | Prisma |
| Auth | JWT (jsonwebtoken) + bcryptjs |
| Validation | Zod |
| Email | Nodemailer (Gmail SMTP) |
| Logging | Winston (console + file) |
| File Upload | Multer (memory storage) |
| Security | Helmet, CORS, express-rate-limit |
| Real-time | SSE (Server-Sent Events) |

---

## 📁 Project Structure

```
Heliflow_Client_Backend/
├── prisma/
│   └── schema.prisma          ← Database schema (16 models)
├── src/
│   ├── index.ts               ← Entry point — Express server setup
│   ├── controllers/           ← Route handlers (business logic)
│   │   ├── auth.controller.ts
│   │   ├── rfq.controller.ts
│   │   ├── vendor.controller.ts
│   │   ├── vendor-portal.controller.ts
│   │   ├── purchase-order.controller.ts
│   │   ├── invoice.controller.ts
│   │   ├── quotation.controller.ts
│   │   ├── approvals.controller.ts
│   │   ├── admin.controller.ts
│   │   ├── dashboard.controller.ts
│   │   ├── notification.controller.ts
│   │   └── webhook.controller.ts
│   ├── routes/                ← API route definitions
│   │   ├── auth.routes.ts
│   │   ├── rfq.routes.ts
│   │   ├── vendor.routes.ts
│   │   ├── purchase-order.routes.ts
│   │   ├── invoice.routes.ts
│   │   ├── quotation.routes.ts
│   │   ├── approvals.routes.ts
│   │   ├── admin.routes.ts
│   │   ├── dashboard.routes.ts
│   │   ├── notification.routes.ts
│   │   ├── procurement.routes.ts
│   │   └── webhook.routes.ts
│   ├── services/              ← Business logic services
│   │   ├── approval-workflow.service.ts   ← Multi-level approval engine
│   │   ├── email.service.ts               ← 6 email templates
│   │   ├── notification.service.ts        ← User + Vendor notifications
│   │   ├── sse.service.ts                 ← Real-time push (SSE)
│   │   ├── scheduler.service.ts           ← Cron-like expired approval checker
│   │   ├── three-way-matching.service.ts  ← PO vs GRN vs Invoice matching
│   │   └── webhook.service.ts             ← Outgoing webhook delivery
│   ├── middleware/
│   │   ├── auth.middleware.ts     ← JWT auth, role guard, magic link
│   │   ├── audit.middleware.ts    ← Audit trail logging
│   │   └── rate-limit.middleware.ts ← 5 rate limiters
│   ├── erp/                   ← ERP connectors (pluggable)
│   │   ├── index.ts               ← Factory pattern connector loader
│   │   ├── syspro.connector.ts
│   │   ├── epicor.connector.ts
│   │   └── acumatica.connector.ts
│   ├── types/index.ts         ← TypeScript interfaces
│   ├── utils/
│   │   ├── prisma.ts          ← Prisma client singleton
│   │   ├── logger.ts          ← Winston logger setup
│   │   └── response.ts        ← Response helpers + ID generators
│   └── validators/index.ts   ← Zod validation schemas
├── .env                       ← Environment configuration
├── package.json
└── tsconfig.json
```

---

## 🗄️ Database Schema (16 Models)

### Core Models

| Model | Purpose |
|---|---|
| `User` | Internal users (admin, clerk, approver) |
| `Role` | Role definitions (Super Admin, Procurement Manager, etc.) |
| `Permission` | Module-level permissions (canView, canCreate, canApprove) |
| `UserRole` | Many-to-many: User ↔ Role |
| `Session` | JWT session tracking (token + expiry) |

### Procurement Models

| Model | Purpose |
|---|---|
| `RFQ` | Request for Quotation — main procurement document |
| `RFQItem` | Line items in an RFQ (name, qty, unit) |
| `RFQVendor` | Which vendors are invited to an RFQ |
| `Vendor` | Vendor master data + portal credentials |
| `VendorPerformance` | Avg quality, delivery, price scores |
| `OrderFeedback` | Post-order vendor rating |
| `Quotation` | Vendor's price quote for an RFQ |
| `QuotationItem` | Line-item pricing in a quotation |
| `PurchaseOrder` | Issued PO after quotation selection |

### Finance Models

| Model | Purpose |
|---|---|
| `Invoice` | AP invoice with 3-way matching fields |
| `GoodsReceivedNote` | GRN — goods receipt confirmation |
| `GRNItem` | Line items in a GRN |

### Workflow Models

| Model | Purpose |
|---|---|
| `ApprovalLevel` | Configurable approval chain levels per module |
| `RequestApproval` | Individual approval request with deadline |
| `Notification` | Internal user notifications |
| `VendorNotification` | Vendor portal notifications |
| `AuditTrail` | Action logging for compliance |

### Key Relationships

```
User ──creates──→ RFQ ──has many──→ RFQItem
                   │
                   ├──invites──→ RFQVendor ──→ Vendor
                   │                             │
                   │                             └──submits──→ Quotation ──→ QuotationItem
                   │
                   ├──selects──→ Quotation
                   │
                   └──generates──→ PurchaseOrder ──→ GoodsReceivedNote ──→ GRNItem
                                       │
                                       └──billed via──→ Invoice (3-way match with GRN)
```

---

## 🔐 Authentication System

### Dual Auth — 2 types of users:

#### 1. Internal Users (`authenticateUser`)
- JWT token sent via `Bearer` header
- Token contains `type: 'user'`
- Session validated in DB (expiry check)
- User's `roles[]` array attached to `req.user`

#### 2. Vendors (`authenticateVendor`)
- Separate `VENDOR_JWT_SECRET` used
- Token contains `type: 'vendor'`
- `req.vendor` gets `{id, email, name}`

#### 3. Magic Link Auth
- Vendor gets an email with a special link
- Query param `?token=...` auto-logs in the vendor
- Can directly access RFQ without manual login

### Role Guard
```typescript
// Only these roles can access:
router.post('/', requireRole('purchase_clerk', 'admin'), createRFQ);
```

### Token Expiry
- User token: **7 days** (default)
- Vendor token: **24 hours** (default)

---

## 🛣️ All API Routes

### Auth (`/api/auth`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/login` | ❌ | Username + password login |
| POST | `/register` | ❌ | New user registration |
| POST | `/logout` | ✅ User | Session delete |
| GET | `/me` | ✅ User | Current user info |
| POST | `/seed` | ❌ | Demo data seed (dev only) |

### RFQ (`/api/rfqs`)
| Method | Path | Auth | Role | Purpose |
|---|---|---|---|---|
| POST | `/` | ✅ | clerk/admin | Create new RFQ |
| GET | `/` | ✅ | any | List all RFQs (with filters) |
| GET | `/:id` | ✅ | any | Get RFQ details |
| PUT | `/:id` | ✅ | clerk/admin | Update RFQ |
| POST | `/:id/send` | ✅ | clerk/admin | Send RFQ to vendors (emails) |
| POST | `/:id/vendors` | ✅ | clerk/admin | Add vendors to RFQ |
| DELETE | `/:id/vendors/:vendorId` | ✅ | clerk/admin | Remove vendor from RFQ |
| GET | `/:rfqId/quotations` | ✅ | any | List quotations for RFQ |
| POST | `/:rfqId/compare` | ✅ | any | Compare quotations side-by-side |
| POST | `/:rfqId/select-quotation` | ✅ | clerk/admin | Select winning quotation |
| POST | `/:rfqId/approve` | ✅ | finance/admin | Approve RFQ |

### Vendors (`/api/vendors`)

**Public Endpoints:**
| Method | Path | Purpose |
|---|---|---|
| GET | `/accept-invitation` | Vendor accepts email invite |
| GET | `/decline-invitation` | Vendor declines email invite |
| POST | `/auth/login` | Vendor portal login |

**Vendor Portal (Vendor Auth):**
| Method | Path | Purpose |
|---|---|---|
| GET | `/rfqs` | Vendor's assigned RFQs |
| GET | `/rfqs/:rfqId` | RFQ details for vendor |
| POST | `/rfqs/:rfqId/quotations` | Submit quotation |
| PUT | `/rfqs/:rfqId/quotations` | Update quotation |
| GET | `/erp-data` | Vendor's ERP data |
| GET | `/notifications` | Vendor notifications |
| PUT | `/notifications/read-all` | Mark all read |
| PUT | `/notifications/:id/read` | Mark one read |

**Internal Management (User Auth):**
| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/` | clerk/admin | Create vendor |
| GET | `/` | any | List all vendors |
| POST | `/bulk-import` | clerk/admin | CSV bulk import |

### Purchase Orders (`/api/purchase-orders`)
| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/` | clerk/admin | Create PO from approved RFQ |
| GET | `/` | any | List all POs |
| GET | `/erp/health` | any | ERP health check |
| GET | `/:poId` | any | PO details |
| POST | `/:poId/send` | clerk/admin | Send PO to vendor (email) |
| POST | `/:poId/grn` | clerk/admin | Record goods received (GRN) |
| PUT | `/:poId/status` | clerk/admin/finance | Update PO status |

### Invoices / AP (`/api/invoices`)
| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/sync` | clerk/admin/finance | Sync invoices from ERP |
| GET | `/` | any | List all invoices |
| GET | `/:id` | any | Invoice details |
| POST | `/:id/register` | clerk/admin/finance | AP registration (Step 1) |
| POST | `/:id/post` | finance_manager/admin | AP posting (Step 2) |
| POST | `/:id/match` | clerk/finance/admin | Run 3-way matching |
| POST | `/:id/post-to-erp` | finance/admin | Post to ERP system |
| PUT | `/:id/status` | finance/admin | Manual status update |

### Approvals (`/api/approvals`)
| Method | Path | Purpose |
|---|---|---|
| GET | `/` | List pending approvals for user |
| GET | `/:module/:referenceId/chain` | View approval chain status |
| POST | `/:id/approve` | Approve a request |
| POST | `/:id/reject` | Reject a request |
| POST | `/:id/return` | Return for revision |

### Admin (`/api/admin`)
| Method | Path | Role | Purpose |
|---|---|---|---|
| GET/POST/PUT/DELETE | `/users/*` | Super Admin/Admin | User CRUD |
| PUT | `/users/:id/toggle-status` | Super Admin/Admin | Activate/deactivate |
| GET/POST/PUT/DELETE | `/roles/*` | Super Admin/Admin | Role CRUD |
| PUT | `/roles/:id/permissions` | Super Admin/Admin | Set permissions |
| GET/POST/PUT/DELETE | `/approval-levels/*` | Super Admin/Admin | Approval chain config |

### Dashboard (`/api/dashboard`)
| Method | Path | Purpose |
|---|---|---|
| GET | `/overview` | Stats (RFQ counts, PO counts, etc.) |
| GET | `/my-tasks` | Role-based task list |
| GET | `/rfq-status` | RFQ distribution report |
| GET | `/notifications` | User notifications |
| PUT | `/notifications/:id/read` | Mark read |
| PUT | `/notifications/read-all` | Mark all read |
| GET | `/stream` | SSE real-time event stream |

### Notifications (`/api/notifications`)
| Method | Path | Purpose |
|---|---|---|
| GET | `/` | List notifications |
| GET | `/unread-count` | Unread count |
| PUT | `/read-all` | Mark all read |
| PUT | `/:id/read` | Mark one read |

### Webhooks (`/api/webhooks`)
| Method | Path | Purpose |
|---|---|---|
| POST | `/incoming` | Generic ERP webhook receiver |
| POST | `/syspro` | SYSPRO webhook |
| POST | `/epicor` | Epicor webhook |
| POST | `/acumatica` | Acumatica webhook |

### Procurement (`/api/procurement`)
| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/vendor-approval-queue` | clerk/admin | Pending vendor approvals |
| POST | `/approve-vendor/:vendorId` | clerk/admin | Approve vendor |
| POST | `/reject-vendor/:vendorId` | clerk/admin | Reject vendor |

---

## ⚙️ Services — Business Logic

### 1. Approval Workflow Service (`approval-workflow.service.ts`)

The most important service. Multi-level approval system:

**How it works:**
1. `initiateApproval(module, referenceId, createdById, documentValue)` — Starts approval chain
2. Looks up `ApprovalLevel` table for the module (e.g., Quotations module has 3 levels)
3. **Value-based routing**: If document value < ₹500 → 2 levels, > ₹500 → 4 levels
4. Creates a `RequestApproval` record for Level 1 with a calculated deadline
5. Notifies all users with the required role

**Actions:**
- **APPROVE** → Creates next level. If last level, calls `handleApprovalChainComplete()`
- **REJECT** → Rejects document + notifies vendor/creator
- **RETURN** → Sends back to creator for revision

**Auto-forwarding:** If an approver misses their deadline, the scheduler auto-forwards to the next level.

**Chain Complete Handlers:**
- `Quotations` → Status = APPROVED, vendor notified
- `PurchaseOrders` → Status = APPROVED, clerk + vendor notified
- `AccountsPayable` → Status = APPROVED, auto-post to ERP, vendor notified

### 2. Email Service (`email.service.ts`)

6 branded HTML email templates:

| Template | Trigger |
|---|---|
| `sendExistingVendorRFQInvite` | Active vendor RFQ invite + magic link |
| `sendNewVendorInvitation` | New vendor accept/decline invite |
| `sendVendorApprovalCredentials` | Approved vendor login credentials |
| `sendVendorRejection` | Rejected vendor notification |
| `sendPOToVendor` | PO issued to vendor |
| `sendPOInfoCopy` | CC vendors "you didn't win" notification |

### 3. Notification Service (`notification.service.ts`)

- `notifyUser(userId, title, message)` — Single user notification + SSE push
- `notifyRole(roleName, title, message)` — Notify all users with a role
- `notifyUsers(userIds[], ...)` — Multiple specific users
- `notifyVendor(vendorId, type, title, message, metadata)` — Vendor portal notification

### 4. SSE Service (`sse.service.ts`)

Real-time push notifications via Server-Sent Events:
- Client connects to `GET /api/dashboard/stream`
- Server pushes events via `res.write()`
- 30-second heartbeat to keep connection alive
- Events: `notification`, `rfq_status_changed`, `po_created`, `approval_required`, etc.

### 5. Scheduler Service (`scheduler.service.ts`)

- Runs every **5 minutes**
- Checks for expired approvals (past deadline)
- Auto-forwards expired approvals to next level
- If final level expires, notifies Super Admin for manual intervention

### 6. Three-Way Matching Service (`three-way-matching.service.ts`)

Invoice verification — matches 3 things:
1. **PO Quantity** — How much was ordered?
2. **GRN Quantity** — How much was actually received? (2% tolerance)
3. **Invoice Value** — Does invoice amount match PO total? (2% tolerance)

Result: `MATCHED` or `MISMATCH` + detailed variance report saved to invoice.

### 7. Webhook Service (`webhook.service.ts`)

- Outgoing webhooks — sends events to external systems
- HMAC-SHA256 signature verification
- Exponential backoff retry (3 attempts)
- Events: `rfq.created`, `po.created`, `vendor.approved`, `invoice.approved`, etc.

---

## 🔌 ERP Connectors

Factory pattern — `ACTIVE_ERP` env variable decides which connector to use:

```
ACTIVE_ERP=none      → NoOpConnector (no ERP)
ACTIVE_ERP=syspro    → SYSPROConnector
ACTIVE_ERP=epicor    → EpicorConnector
ACTIVE_ERP=acumatica → AcumaticaConnector
```

### ERPConnector Interface
Every connector implements these methods:
- `createPurchaseOrder(po)` — Create PO in ERP
- `getPurchaseOrder(poNumber)` — Fetch PO from ERP
- `getInvoices(vendorCode)` — Fetch vendor invoices
- `getDocuments(referenceId)` — Get attached documents
- `syncVendor(vendor)` — Sync vendor data to ERP
- `postApprovedInvoice(invoice)` — Post approved invoice to ERP
- `healthCheck()` — Test ERP connection

---

## 🛡️ Middleware

### 1. Auth Middleware
- `authenticateUser` — JWT verify + session check + attach user data
- `authenticateVendor` — Vendor JWT verify
- `authenticateMagicLink` — Query param token verify
- `requireRole(...roles)` — Role-based access control

### 2. Audit Middleware
- `auditLog(action, module)` — Route-level audit trail
- `createAuditEntry(userId, action, module)` — Programmatic audit log
- Non-blocking (uses `setImmediate`)

### 3. Rate Limiting (5 limiters)
| Limiter | Window | Max Requests | Used For |
|---|---|---|---|
| `generalLimiter` | 15 min | 100 | All `/api/` routes |
| `vendorLimiter` | 15 min | 30 | Vendor portal |
| `authLimiter` | 15 min | 10 | Login/register |
| `quotationLimiter` | 1 hour | 20 | Quotation submission |
| `bulkImportLimiter` | 1 hour | 5 | CSV vendor import |

---

## 🔄 Complete Procurement Flow

```
1. VENDOR CREATION
   Admin creates vendor → Status: PENDING_APPROVAL
   → Email invitation sent (accept/decline links)
   → Vendor accepts → Status changes
   → Admin approves → Credentials email sent → Vendor can login

2. RFQ CREATION
   Clerk creates RFQ (items + vendors) → Status: DRAFT
   → Clerk sends RFQ → Status: SENT
   → Emails go to all invited vendors (magic links)

3. QUOTATION
   Vendor logs into portal → Sees RFQ
   → Submits quotation (prices for each item)
   → RFQ status → QUOTATIONS_RECEIVED

4. EVALUATION
   Clerk compares quotations → Selects best one
   → Sends to approval workflow
   → Multi-level approval (role-based, deadline-based)

5. PURCHASE ORDER
   After RFQ approval → PO created from selected quotation
   → PO sent to approval workflow
   → After approval → PO emailed to vendor
   → PO synced to ERP (if configured)

6. GOODS RECEIPT (GRN)
   Vendor delivers goods → Clerk records GRN
   → GRN items: ordered qty vs received qty vs accepted qty

7. INVOICING & AP
   Invoice created/synced from ERP
   → 3-Way Matching: PO ↔ GRN ↔ Invoice
   → AP Registration (Step 1) → AP Posting (Step 2)
   → Approval workflow → Auto-post to ERP
   → Payment processing

8. THROUGHOUT: Notifications, audit trail, SSE real-time updates
```

---

## 🔧 Utility Functions (`utils/`)

### response.ts
- `sendSuccess(res, data, message, statusCode)` — Standard success response
- `sendError(res, error, code, statusCode)` — Standard error response
- `generateRFQNumber()` → `RFQ-20260520-4832`
- `generatePONumber()` → `PO-20260520-7291`
- `generateTempPassword(12)` — Random password for vendor approval
- `parsePagination(query)` — Page/limit/skip extraction

### prisma.ts
- Singleton Prisma client (global cache in dev to prevent hot-reload leaks)
- `connectDB()` — Connect + exit on failure

### logger.ts
- Winston logger: Console (colorized) + File (`logs/error.log`, `logs/combined.log`)
- Format: `YYYY-MM-DD HH:mm:ss [level]: message`

---

## ✅ Validation (Zod Schemas)

| Schema | Fields |
|---|---|
| `loginSchema` | username, password |
| `registerSchema` | username, email, password, fullName, companyCode, department?, phone?, roleName |
| `createRFQSchema` | title, description?, priority, department?, closingDate?, currency, items[], vendorIds? |
| `submitQuotationSchema` | totalPrice, leadTimeDays?, paymentTerms?, items[] |
| `createPOSchema` | rfqId, ccVendorIds?, notes? |
| `createVendorSchema` | name, email, phone?, address? |
| `orderFeedbackSchema` | vendorId, quality(1-5), deliveryOnTime, priceRating(1-5) |
| `createApprovalLevelSchema` | module, requiredRole, timeLimitHours |

Generic `validate(schema, data)` function — returns `{data, errors}`.

---

## 🌐 Environment Variables

| Category | Key Variables |
|---|---|
| Server | `PORT=3000`, `NODE_ENV=development` |
| URLs | `FRONTEND_URL`, `VENDOR_PORTAL_URL` |
| Database | `DATABASE_URL` (Neon PostgreSQL) |
| JWT | `JWT_SECRET`, `JWT_EXPIRES_IN=7d`, `VENDOR_JWT_SECRET`, `VENDOR_JWT_EXPIRES_IN=24h` |
| Email | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `COMPANY_NAME` |
| ERP | `ACTIVE_ERP=none`, per-ERP configs for SYSPRO/Epicor/Acumatica |
| Webhooks | `WEBHOOK_SECRET`, retry/timeout settings |

---

## 🚀 Getting Started

```bash
# Install dependencies
npm install

# Generate Prisma client
npm run prisma:generate

# Run database migrations
npm run prisma:migrate

# Start dev server (hot reload)
npm run dev

# Seed demo data (dev only)
# POST http://localhost:3000/api/auth/seed

# View database in browser
npm run prisma:studio

# Build for production
npm run build
npm start
```

### Demo Users (after seeding)
| Username | Password | Role |
|---|---|---|
| `admin` | `admin123` | Super Admin |
| `procurement` | `proc123` | Procurement Manager |
| `finance` | `fin123` | Finance Approver |

---

## 📝 Summary

This is a **production-grade procurement backend** with:
- ✅ Dual authentication (Internal + Vendor portal)
- ✅ Role-based access control (RBAC)
- ✅ Multi-level approval workflow with auto-forwarding
- ✅ Complete procurement cycle (RFQ → Quotation → PO → GRN → Invoice)
- ✅ 3-Way Matching for invoice verification
- ✅ Pluggable ERP connectors (SYSPRO, Epicor, Acumatica)
- ✅ Real-time notifications (SSE)
- ✅ Email notifications (6 templates)
- ✅ Outgoing webhooks with retry
- ✅ Audit trail for compliance
- ✅ Rate limiting & security (Helmet, CORS)
- ✅ Zod validation on all inputs
- ✅ Winston structured logging
