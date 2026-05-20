import { Router } from 'express';
import { receiveWebhook } from '../controllers/webhook.controller';

const router = Router();

// ERP webhook receiver — no auth, uses signature verification
router.post('/incoming', receiveWebhook);
router.post('/syspro', receiveWebhook);
router.post('/epicor', receiveWebhook);
router.post('/acumatica', receiveWebhook);

export default router;
