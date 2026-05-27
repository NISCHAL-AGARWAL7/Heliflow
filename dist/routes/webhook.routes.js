"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const webhook_controller_1 = require("../controllers/webhook.controller");
const router = (0, express_1.Router)();
// ERP webhook receiver — no auth, uses signature verification
router.post('/incoming', webhook_controller_1.receiveWebhook);
router.post('/syspro', webhook_controller_1.receiveWebhook);
router.post('/epicor', webhook_controller_1.receiveWebhook);
router.post('/acumatica', webhook_controller_1.receiveWebhook);
exports.default = router;
//# sourceMappingURL=webhook.routes.js.map