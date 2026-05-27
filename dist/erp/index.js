"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getERPConnector = getERPConnector;
exports.getActiveERPName = getActiveERPName;
exports.getSysproDataMode = getSysproDataMode;
exports.resetERPConnector = resetERPConnector;
const syspro_connector_1 = require("./syspro.connector");
const syspro_mock_connector_1 = require("./syspro/syspro-mock.connector");
const epicor_connector_1 = require("./epicor.connector");
const acumatica_connector_1 = require("./acumatica.connector");
const logger_1 = require("../utils/logger");
class NoOpConnector {
    constructor() {
        this.name = 'none';
        this.isEnabled = () => false;
    }
    async createPurchaseOrder() { return { success: false, error: 'No ERP configured' }; }
    async getPurchaseOrder() { return null; }
    async getInvoices() { return []; }
    async getDocuments() { return []; }
    async syncVendor() { return { success: false, error: 'No ERP configured' }; }
    async postApprovedInvoice() { return { success: false, error: 'No ERP configured' }; }
    async healthCheck() { return false; }
}
let _connector = null;
function resolveSysproConnector() {
    const dataMode = (process.env.SYSPRO_DATA_MODE || 'mock').toLowerCase();
    const liveEnabled = process.env.SYSPRO_ENABLED === 'true';
    if (dataMode === 'live' && liveEnabled) {
        logger_1.logger.info('SYSPRO connector: LIVE (WCF REST)');
        return new syspro_connector_1.SYSPROConnector();
    }
    logger_1.logger.info('SYSPRO connector: MOCK DB (SYSPRO-shaped data)');
    return new syspro_mock_connector_1.SYSPROMockConnector();
}
function getERPConnector() {
    if (_connector)
        return _connector;
    const provider = (process.env.ACTIVE_ERP || 'none');
    switch (provider) {
        case 'syspro':
            _connector = resolveSysproConnector();
            break;
        case 'epicor':
            _connector = new epicor_connector_1.EpicorConnector();
            break;
        case 'acumatica':
            _connector = new acumatica_connector_1.AcumaticaConnector();
            break;
        default:
            _connector = new NoOpConnector();
    }
    if (provider !== 'none') {
        logger_1.logger.info(`ERP Connector initialized: ${_connector.name}`);
    }
    return _connector;
}
function getActiveERPName() {
    return process.env.ACTIVE_ERP || 'none';
}
function getSysproDataMode() {
    if (process.env.ACTIVE_ERP !== 'syspro')
        return 'n/a';
    return process.env.SYSPRO_DATA_MODE || 'mock';
}
/** Reset connector (e.g. after env change in tests) */
function resetERPConnector() {
    _connector = null;
}
//# sourceMappingURL=index.js.map