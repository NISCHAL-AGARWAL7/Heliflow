"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.bulkImportLimiter = exports.quotationLimiter = exports.authLimiter = exports.vendorLimiter = exports.generalLimiter = void 0;
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const windowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'); // 15 min default
// General API rate limit
exports.generalLimiter = (0, express_rate_limit_1.default)({
    windowMs,
    max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100'),
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests, please try again later.', code: 'RATE_LIMITED' },
});
// Vendor portal - stricter limit
exports.vendorLimiter = (0, express_rate_limit_1.default)({
    windowMs,
    max: parseInt(process.env.VENDOR_RATE_LIMIT_MAX || '30'),
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests from vendor portal.', code: 'RATE_LIMITED' },
    keyGenerator: (req) => {
        // Rate limit by vendor JWT if available, else IP
        const auth = req.headers.authorization;
        if (auth)
            return `vendor:${auth.substring(0, 40)}`;
        return req.ip || 'unknown';
    },
});
// Auth endpoints - very strict
exports.authLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000, // 15 min always
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many login attempts, please wait 15 minutes.', code: 'AUTH_RATE_LIMITED' },
});
// Quotation submission limiter
exports.quotationLimiter = (0, express_rate_limit_1.default)({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Quotation submission limit reached.', code: 'RATE_LIMITED' },
});
// Bulk import limiter
exports.bulkImportLimiter = (0, express_rate_limit_1.default)({
    windowMs: 60 * 60 * 1000,
    max: 5,
    message: { success: false, error: 'Bulk import rate limit reached.', code: 'RATE_LIMITED' },
});
//# sourceMappingURL=rate-limit.middleware.js.map