"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.erpHealth = erpHealth;
exports.sysproMockOverview = sysproMockOverview;
exports.sysproSyncToHeliflow = sysproSyncToHeliflow;
const response_1 = require("../utils/response");
const erp_1 = require("../erp");
const mock_db_1 = require("../erp/syspro/mock-db");
const syspro_sync_service_1 = require("../erp/syspro/syspro-sync.service");
async function erpHealth(_req, res) {
    const erp = (0, erp_1.getERPConnector)();
    const healthy = await erp.healthCheck();
    (0, response_1.sendSuccess)(res, {
        activeErp: (0, erp_1.getActiveERPName)(),
        connector: erp.name,
        healthy,
        sysproDataMode: (0, erp_1.getSysproDataMode)(),
        sysproEnabled: process.env.SYSPRO_ENABLED === 'true',
    });
}
async function sysproMockOverview(_req, res) {
    if ((0, erp_1.getActiveERPName)() !== 'syspro') {
        (0, response_1.sendError)(res, 'ACTIVE_ERP is not syspro', 'ERP_NOT_SYSPRO');
        return;
    }
    const db = (0, mock_db_1.getSysproMockDb)();
    (0, response_1.sendSuccess)(res, {
        companyId: db.companyId,
        counts: {
            suppliers: db.suppliers.length,
            stockItems: db.stockItems.length,
            purchaseOrders: db.purchaseOrders.length,
            invoices: db.invoices.length,
            documents: db.documents.length,
        },
        suppliers: db.suppliers.map((s) => ({
            Supplier: s.Supplier,
            SupplierName: s.SupplierName,
            Email: s.Email,
        })),
    });
}
async function sysproSyncToHeliflow(req, res) {
    try {
        const result = await (0, syspro_sync_service_1.syncSysproToHeliflow)();
        (0, response_1.sendSuccess)(res, result, 'SYSPRO data synced to Heliflow database');
    }
    catch (err) {
        (0, response_1.sendError)(res, err instanceof Error ? err.message : 'Sync failed', 'SYNC_ERROR', 500);
    }
}
//# sourceMappingURL=erp.controller.js.map