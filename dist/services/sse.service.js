"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SSE_EVENTS = exports.sseService = void 0;
const logger_1 = require("../utils/logger");
class SSEService {
    constructor() {
        this.clients = new Map();
    }
    addClient(userId, res) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
        // Send initial heartbeat
        res.write('data: {"type":"connected"}\n\n');
        const client = { userId, res, connectedAt: new Date() };
        const existing = this.clients.get(userId) || [];
        this.clients.set(userId, [...existing, client]);
        logger_1.logger.debug(`SSE client connected: userId=${userId}, total=${existing.length + 1}`);
        // Heartbeat every 30s to keep connection alive
        const heartbeat = setInterval(() => {
            res.write(': heartbeat\n\n');
        }, 30000);
        res.on('close', () => {
            clearInterval(heartbeat);
            this.removeClient(userId, res);
            logger_1.logger.debug(`SSE client disconnected: userId=${userId}`);
        });
    }
    removeClient(userId, res) {
        const clients = this.clients.get(userId) || [];
        const updated = clients.filter((c) => c.res !== res);
        if (updated.length === 0) {
            this.clients.delete(userId);
        }
        else {
            this.clients.set(userId, updated);
        }
    }
    sendToUser(userId, event, data) {
        const clients = this.clients.get(userId);
        if (!clients?.length)
            return;
        const payload = JSON.stringify({ type: event, data, timestamp: new Date().toISOString() });
        const message = `data: ${payload}\n\n`;
        clients.forEach((client) => {
            try {
                client.res.write(message);
            }
            catch {
                this.removeClient(userId, client.res);
            }
        });
    }
    broadcast(event, data) {
        const payload = JSON.stringify({ type: event, data, timestamp: new Date().toISOString() });
        const message = `data: ${payload}\n\n`;
        this.clients.forEach((clients) => {
            clients.forEach((client) => {
                try {
                    client.res.write(message);
                }
                catch {
                    // ignore
                }
            });
        });
    }
    getConnectedCount() {
        let count = 0;
        this.clients.forEach((clients) => (count += clients.length));
        return count;
    }
}
exports.sseService = new SSEService();
// Notification event types
exports.SSE_EVENTS = {
    NOTIFICATION: 'notification',
    RFQ_STATUS_CHANGED: 'rfq_status_changed',
    QUOTATION_RECEIVED: 'quotation_received',
    PO_CREATED: 'po_created',
    VENDOR_APPROVED: 'vendor_approved',
    APPROVAL_REQUIRED: 'approval_required',
    ERP_SYNC_COMPLETE: 'erp_sync_complete',
    // Approval workflow events
    APPROVAL_LEVEL_COMPLETE: 'approval_level_complete',
    APPROVAL_CHAIN_COMPLETE: 'approval_chain_complete',
    APPROVAL_AUTO_FORWARDED: 'approval_auto_forwarded',
    APPROVAL_DEADLINE_WARNING: 'approval_deadline_warning',
    // Quotation & vendor events
    QUOTATION_STATUS_CHANGED: 'quotation_status_changed',
    VENDOR_NOTIFICATION: 'vendor_notification',
};
//# sourceMappingURL=sse.service.js.map