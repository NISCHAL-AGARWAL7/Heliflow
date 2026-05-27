import { ERPConnector, ERPProvider } from '../types';
import { SYSPROConnector } from './syspro.connector';
import { SYSPROMockConnector } from './syspro/syspro-mock.connector';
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

function resolveSysproConnector(): ERPConnector {
  const dataMode = (process.env.SYSPRO_DATA_MODE || 'mock').toLowerCase();
  const liveEnabled = process.env.SYSPRO_ENABLED === 'true';

  if (dataMode === 'live' && liveEnabled) {
    logger.info('SYSPRO connector: LIVE (WCF REST)');
    return new SYSPROConnector();
  }

  logger.info('SYSPRO connector: MOCK DB (SYSPRO-shaped data)');
  return new SYSPROMockConnector();
}

export function getERPConnector(): ERPConnector {
  if (_connector) return _connector;

  const provider = (process.env.ACTIVE_ERP || 'none') as ERPProvider;

  switch (provider) {
    case 'syspro':
      _connector = resolveSysproConnector();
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
    logger.info(`ERP Connector initialized: ${_connector.name}`);
  }

  return _connector;
}

export function getActiveERPName(): string {
  return process.env.ACTIVE_ERP || 'none';
}

export function getSysproDataMode(): string {
  if (process.env.ACTIVE_ERP !== 'syspro') return 'n/a';
  return process.env.SYSPRO_DATA_MODE || 'mock';
}

/** Reset connector (e.g. after env change in tests) */
export function resetERPConnector(): void {
  _connector = null;
}
