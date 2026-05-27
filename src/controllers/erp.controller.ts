import { Request, Response } from 'express';
import { AuthRequest } from '../types';
import { sendSuccess, sendError } from '../utils/response';
import { getERPConnector, getActiveERPName, getSysproDataMode } from '../erp';
import { getSysproMockDb } from '../erp/syspro/mock-db';
import { syncSysproToHeliflow } from '../erp/syspro/syspro-sync.service';

export async function erpHealth(_req: Request, res: Response): Promise<void> {
  const erp = getERPConnector();
  const healthy = await erp.healthCheck();

  sendSuccess(res, {
    activeErp: getActiveERPName(),
    connector: erp.name,
    healthy,
    sysproDataMode: getSysproDataMode(),
    sysproEnabled: process.env.SYSPRO_ENABLED === 'true',
  });
}

export async function sysproMockOverview(_req: Request, res: Response): Promise<void> {
  if (getActiveERPName() !== 'syspro') {
    sendError(res, 'ACTIVE_ERP is not syspro', 'ERP_NOT_SYSPRO');
    return;
  }

  const db = getSysproMockDb();
  sendSuccess(res, {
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

export async function sysproSyncToHeliflow(req: AuthRequest, res: Response): Promise<void> {
  try {
    const result = await syncSysproToHeliflow();
    sendSuccess(res, result, 'SYSPRO data synced to Heliflow database');
  } catch (err) {
    sendError(res, err instanceof Error ? err.message : 'Sync failed', 'SYNC_ERROR', 500);
  }
}
