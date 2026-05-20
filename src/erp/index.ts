import { ERPConnector, ERPProvider } from '../types';
import { SYSPROConnector } from './syspro.connector';
import { EpicorConnector } from './epicor.connector';
import { AcumaticaConnector } from './acumatica.connector';
import { logger } from '../utils/logger';

class NoOpConnector implements ERPConnector {
  name = 'none';
  isEnabled = () => false;
  async createPurchaseOrder() { return { success: false, error: 'No ERP configured' }; }
  async getPurchaseOrder() { return null; }
  async getInvoices() { return []; }
  async getDocuments() { return []; }
  async syncVendor() { return { success: false, error: 'No ERP configured' }; }
  async postApprovedInvoice() { return { success: false, error: 'No ERP configured' }; }
  async healthCheck() { return false; }
}

let _connector: ERPConnector | null = null;

export function getERPConnector(): ERPConnector {
  if (_connector) return _connector;

  const provider = (process.env.ACTIVE_ERP || 'none') as ERPProvider;

  switch (provider) {
    case 'syspro':
      _connector = new SYSPROConnector();
      break;
    case 'epicor':
      _connector = new EpicorConnector();
      break;
    case 'acumatica':
      _connector = new AcumaticaConnector();
      break;
    default:
      _connector = new NoOpConnector();
  }

  if (provider !== 'none') {
    logger.info(`ERP Connector initialized: ${provider.toUpperCase()}`);
  }

  return _connector;
}

export function getActiveERPName(): string {
  return process.env.ACTIVE_ERP || 'none';
}
