// ============================================================
// routes/auth.routes.ts
// ============================================================
import { Router } from 'express';
import { userLogin, userLogout, getMe, userRegister, seedDemoUsers, getMyProfileDocuments, updateMyProfile, userChangePassword } from '../controllers/auth.controller';
import { authenticateUser } from '../middleware/auth.middleware';
import { authLimiter } from '../middleware/rate-limit.middleware';

const router = Router();

router.post('/login', authLimiter, userLogin);
router.post('/register', authLimiter, userRegister);
router.post('/logout', authenticateUser, userLogout);
router.get('/me', authenticateUser, getMe);
router.get('/profile/documents', authenticateUser, getMyProfileDocuments);
router.put('/profile', authenticateUser, updateMyProfile);
router.post('/change-password', authenticateUser, userChangePassword);
router.post('/seed', seedDemoUsers);

export default router;
