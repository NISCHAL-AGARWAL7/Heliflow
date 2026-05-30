"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendSuccess = sendSuccess;
exports.sendError = sendError;
exports.generateRFQNumber = generateRFQNumber;
exports.generatePONumber = generatePONumber;
exports.generatePaymentNumber = generatePaymentNumber;
exports.generateSONumber = generateSONumber;
exports.generateTempPassword = generateTempPassword;
exports.parsePagination = parsePagination;
function sendSuccess(res, data, message, statusCode = 200) {
    const response = { success: true, data, message };
    res.status(statusCode).json(response);
}
function sendError(res, error, code, statusCode = 400) {
    const response = { success: false, error, code };
    res.status(statusCode).json(response);
}
function generateRFQNumber() {
    const date = new Date();
    const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `RFQ-${ymd}-${rand}`;
}
function generatePONumber() {
    const date = new Date();
    const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `PO-${ymd}-${rand}`;
}
function generatePaymentNumber() {
    const date = new Date();
    const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `PAY-${ymd}-${rand}`;
}
function generateSONumber() {
    const date = new Date();
    const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `SO-${ymd}-${rand}`;
}
function generateTempPassword(length = 12) {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
    return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}
function parsePagination(query) {
    const page = Math.max(1, parseInt(String(query.page || '1')));
    const limit = Math.min(100, Math.max(1, parseInt(String(query.limit || '20'))));
    const skip = (page - 1) * limit;
    return { page, limit, skip };
}
//# sourceMappingURL=response.js.map