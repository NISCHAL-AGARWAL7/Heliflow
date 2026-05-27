// ============================================================
// routes/signature.routes.ts — E-Signature endpoints
// ============================================================
import { Router } from 'express';
import {
  listSignatures,
  createSignature,
  deleteSignature,
  setDefaultSignature,
  signDocument,
  getDocumentSignatures,
} from '../controllers/signature.controller';
import { authenticateUser } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

// List user's saved signatures
router.get('/', listSignatures);

// Save a new signature
router.post('/', createSignature);

// Delete a saved signature
router.delete('/:id', deleteSignature);

// Set a signature as default
router.put('/:id/default', setDefaultSignature);

// Apply signature to a document
router.post('/sign', signDocument);

// Get all signatures on a specific document
router.get('/document/:module/:referenceId', getDocumentSignatures);

export default router;
