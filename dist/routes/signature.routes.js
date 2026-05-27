"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// ============================================================
// routes/signature.routes.ts — E-Signature endpoints
// ============================================================
const express_1 = require("express");
const signature_controller_1 = require("../controllers/signature.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
// List user's saved signatures
router.get('/', signature_controller_1.listSignatures);
// Save a new signature
router.post('/', signature_controller_1.createSignature);
// Delete a saved signature
router.delete('/:id', signature_controller_1.deleteSignature);
// Set a signature as default
router.put('/:id/default', signature_controller_1.setDefaultSignature);
// Apply signature to a document
router.post('/sign', signature_controller_1.signDocument);
// Get all signatures on a specific document
router.get('/document/:module/:referenceId', signature_controller_1.getDocumentSignatures);
exports.default = router;
//# sourceMappingURL=signature.routes.js.map