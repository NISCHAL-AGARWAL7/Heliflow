import nodemailer from 'nodemailer';
import { logger } from '../utils/logger';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const company = process.env.COMPANY_NAME || 'Heliflow';
const vendorPortal = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';

async function sendMail(to: string, subject: string, html: string): Promise<void> {
  try {
    await transporter.sendMail({
      from: `"${company}" <${process.env.EMAIL_FROM}>`,
      to,
      subject,
      html,
    });
    logger.info(`Email sent to ${to}: ${subject}`);
  } catch (err) {
    logger.error(`Email failed to ${to}: ${String(err)}`);
    // Don't throw — email failure shouldn't break workflow
  }
}

function baseLayout(content: string): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <style>
    body { font-family: Arial, sans-serif; background: #f5f5f5; margin: 0; padding: 20px; }
    .card { background: white; max-width: 600px; margin: 0 auto; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    .header { background: #1e40af; color: white; padding: 24px; text-align: center; }
    .header h1 { margin: 0; font-size: 22px; }
    .body { padding: 28px; color: #333; line-height: 1.6; }
    .btn { display: inline-block; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; margin: 8px 4px; }
    .btn-primary { background: #1e40af; color: white; }
    .btn-success { background: #16a34a; color: white; }
    .btn-danger { background: #dc2626; color: white; }
    .info-box { background: #eff6ff; border-left: 4px solid #1e40af; padding: 14px; margin: 16px 0; border-radius: 4px; }
    .credentials { background: #f0fdf4; border: 1px solid #86efac; padding: 16px; border-radius: 6px; font-family: monospace; }
    .footer { text-align: center; color: #888; font-size: 12px; padding: 16px; border-top: 1px solid #eee; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header"><h1>${company} Procurement</h1></div>
    <div class="body">${content}</div>
    <div class="footer">© ${new Date().getFullYear()} ${company}. This is an automated email.</div>
  </div>
</body>
</html>`;
}

// ─── Template 1: Existing Vendor RFQ Invitation ───────────────────────────
export async function sendExistingVendorRFQInvite(params: {
  vendorEmail: string;
  vendorName: string;
  rfqNumber: string;
  rfqTitle: string;
  magicLink: string;
}): Promise<void> {
  const { vendorEmail, vendorName, rfqNumber, rfqTitle, magicLink } = params;
  const html = baseLayout(`
    <p>Dear <strong>${vendorName}</strong>,</p>
    <p>You have been invited to submit a quotation for the following RFQ:</p>
    <div class="info-box">
      <strong>RFQ Number:</strong> ${rfqNumber}<br/>
      <strong>Title:</strong> ${rfqTitle}
    </div>
    <p>Click the button below to access the RFQ and submit your quotation. The link will log you in automatically.</p>
    <p style="text-align:center">
      <a href="${magicLink}" class="btn btn-primary">📋 View RFQ &amp; Submit Quotation</a>
    </p>
    <p><small>Link expires in 24 hours. If you have trouble, log in to the vendor portal directly: <a href="${vendorPortal}">${vendorPortal}</a></small></p>
  `);
  await sendMail(vendorEmail, `New RFQ #${rfqNumber} — ${rfqTitle}`, html);
}

// ─── Template 2: New Vendor Invitation (Accept/Decline) ──────────────────
export async function sendNewVendorInvitation(params: {
  vendorEmail: string;
  vendorName: string;
  rfqNumber: string;
  rfqTitle: string;
  acceptLink: string;
  declineLink: string;
}): Promise<void> {
  const { vendorEmail, vendorName, rfqNumber, rfqTitle, acceptLink, declineLink } = params;
  const html = baseLayout(`
    <p>Dear <strong>${vendorName}</strong>,</p>
    <p><strong>${company}</strong> has invited you to participate in a procurement RFQ:</p>
    <div class="info-box">
      <strong>RFQ Number:</strong> ${rfqNumber}<br/>
      <strong>Title:</strong> ${rfqTitle}
    </div>
    <p>Please respond to this invitation:</p>
    <p style="text-align:center">
      <a href="${acceptLink}" class="btn btn-success">✅ Accept Invitation</a>
      <a href="${declineLink}" class="btn btn-danger">❌ Decline</a>
    </p>
    <p>If you accept, your account will be reviewed and approved by our procurement team. You will receive login credentials once approved.</p>
    <p><small>If you did not expect this email, you can safely ignore it.</small></p>
  `);
  await sendMail(vendorEmail, `Invitation to Participate: RFQ ${rfqNumber} — ${rfqTitle}`, html);
}

// ─── Template 3: Vendor Approval — Credentials ───────────────────────────
export async function sendVendorApprovalCredentials(params: {
  vendorEmail: string;
  vendorName: string;
  tempPassword: string;
  rfqNumber?: string;
}): Promise<void> {
  const { vendorEmail, vendorName, tempPassword, rfqNumber } = params;
  const html = baseLayout(`
    <p>Dear <strong>${vendorName}</strong>,</p>
    <p>Great news! Your vendor account has been <strong>approved</strong> by ${company}.</p>
    ${rfqNumber ? `<p>You can now submit a quotation for RFQ <strong>#${rfqNumber}</strong>.</p>` : ''}
    <div class="credentials">
      <strong>Your Login Credentials:</strong><br/><br/>
      🌐 Portal URL: <a href="${vendorPortal}">${vendorPortal}</a><br/>
      📧 Email: ${vendorEmail}<br/>
      🔑 Temporary Password: <code>${tempPassword}</code>
    </div>
    <p style="text-align:center; margin-top:20px">
      <a href="${vendorPortal}" class="btn btn-primary">🚀 Login to Portal</a>
    </p>
    <p><strong>Important:</strong> Please change your password immediately after your first login.</p>
  `);
  await sendMail(vendorEmail, `✅ Vendor Portal Access Approved — ${company}`, html);
}

// ─── Template 4: Vendor Rejection ────────────────────────────────────────
export async function sendVendorRejection(params: {
  vendorEmail: string;
  vendorName: string;
  reason?: string;
}): Promise<void> {
  const { vendorEmail, vendorName, reason } = params;
  const html = baseLayout(`
    <p>Dear <strong>${vendorName}</strong>,</p>
    <p>Thank you for your interest in partnering with <strong>${company}</strong>.</p>
    <p>After reviewing your application, we regret to inform you that your vendor registration has not been approved at this time.</p>
    ${reason ? `<div class="info-box"><strong>Reason:</strong> ${reason}</div>` : ''}
    <p>If you believe this is an error or would like to reapply in the future, please contact our procurement team.</p>
  `);
  await sendMail(vendorEmail, `Vendor Registration Update — ${company}`, html);
}

// ─── Template 5: PO Sent to Primary Vendor ───────────────────────────────
export async function sendPOToVendor(params: {
  vendorEmail: string;
  vendorName: string;
  poNumber: string;
  totalAmount: number;
  currency?: string;
  portalLink: string;
  erpSource?: string;
}): Promise<void> {
  const { vendorEmail, vendorName, poNumber, totalAmount, currency = 'USD', portalLink, erpSource } = params;
  const html = baseLayout(`
    <p>Dear <strong>${vendorName}</strong>,</p>
    <p>A Purchase Order has been issued to your company by <strong>${company}</strong>.</p>
    <div class="info-box">
      <strong>PO Number:</strong> ${poNumber}<br/>
      <strong>Total Amount:</strong> ${currency} ${totalAmount.toLocaleString()}<br/>
      ${erpSource ? `<strong>ERP System:</strong> ${erpSource.toUpperCase()}` : ''}
    </div>
    <p>Please review and acknowledge the Purchase Order through our vendor portal.</p>
    <p style="text-align:center">
      <a href="${portalLink}" class="btn btn-primary">📄 View Purchase Order</a>
    </p>
    <p>Please acknowledge receipt within <strong>2 business days</strong>. If you have any questions, contact our procurement team.</p>
  `);
  await sendMail(vendorEmail, `Purchase Order #${poNumber} — ${company}`, html);
}

// ─── Template 6: PO Info Copy (CC Vendors) ───────────────────────────────
export async function sendPOInfoCopy(params: {
  vendorEmail: string;
  vendorName: string;
  poNumber: string;
  rfqNumber: string;
  winningVendorName: string;
}): Promise<void> {
  const { vendorEmail, vendorName, poNumber, rfqNumber, winningVendorName } = params;
  const html = baseLayout(`
    <p>Dear <strong>${vendorName}</strong>,</p>
    <p>This is an informational notification regarding RFQ <strong>#${rfqNumber}</strong>.</p>
    <div class="info-box">
      The Purchase Order <strong>#${poNumber}</strong> for this RFQ has been awarded to <strong>${winningVendorName}</strong>.
    </div>
    <p>Thank you for participating in the quotation process. We value your engagement and look forward to working with you on future opportunities.</p>
  `);
  await sendMail(vendorEmail, `RFQ #${rfqNumber} — Purchase Order Award Notification`, html);
}
