"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// ============================================================
// routes/auth.routes.ts
// ============================================================
const express_1 = require("express");
const auth_controller_1 = require("../controllers/auth.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const rate_limit_middleware_1 = require("../middleware/rate-limit.middleware");
const router = (0, express_1.Router)();
router.post('/login', rate_limit_middleware_1.authLimiter, auth_controller_1.userLogin);
router.post('/register', rate_limit_middleware_1.authLimiter, auth_controller_1.userRegister);
router.post('/logout', auth_middleware_1.authenticateUser, auth_controller_1.userLogout);
router.get('/me', auth_middleware_1.authenticateUser, auth_controller_1.getMe);
router.get('/profile/documents', auth_middleware_1.authenticateUser, auth_controller_1.getMyProfileDocuments);
router.put('/profile', auth_middleware_1.authenticateUser, auth_controller_1.updateMyProfile);
router.post('/change-password', auth_middleware_1.authenticateUser, auth_controller_1.userChangePassword);
router.post('/seed', auth_controller_1.seedDemoUsers);
exports.default = router;
//# sourceMappingURL=auth.routes.js.map