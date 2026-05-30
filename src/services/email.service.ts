import nodemailer from 'nodemailer';
import ExcelJS from 'exceljs';
import { logger } from '../utils/logger';

/** Gmail app passwords are often pasted with spaces — strip them for auth */
function smtpPassword(): string {
  return (process.env.SMTP_PASS || '').replace(/\s/g, '');
}

function isEmailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && smtpPassword() && process.env.EMAIL_FROM);
}

const smtpPort = parseInt(process.env.SMTP_PORT || '587');
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: smtpPort,
  secure: process.env.SMTP_SECURE === 'true',
  requireTLS: smtpPort === 587,
  auth: {
    user: process.env.SMTP_USER,
    pass: smtpPassword(),
  },
});

/** Call on server start — logs whether SMTP is ready */
export async function verifyEmailTransport(): Promise<boolean> {
  if (!isEmailConfigured()) {
    logger.warn(
      'Email disabled: set SMTP_HOST, SMTP_USER, SMTP_PASS (Gmail app password), and EMAIL_FROM in .env'
    );
    return false;
  }
  try {
    await transporter.verify();
    logger.info(`SMTP ready (${process.env.SMTP_HOST}, from ${process.env.EMAIL_FROM})`);
    return true;
  } catch (err) {
    logger.error(`SMTP verification failed: ${String(err)}`);
    logger.error('Vendor emails will not send until SMTP is fixed (use a Gmail App Password, not your login password).');
    return false;
  }
}

const company = process.env.COMPANY_NAME || 'Heliflow';
const vendorPortal = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';

type OnboardingInvitationItem = {
  itemCode: string;
  itemName: string;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function buildOnboardingItemsWorkbook(params: {
  inviteCode: string;
  vendorName: string;
  items: OnboardingInvitationItem[];
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = company;
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheet = workbook.addWorksheet('Item Requirements', {
    views: [{ showGridLines: false }],
    properties: { defaultRowHeight: 22 },
  });

  sheet.columns = [
    { key: 'srNo', width: 12 },
    { key: 'itemCode', width: 24 },
    { key: 'itemName', width: 42 },
  ];

  sheet.mergeCells('A1:C1');
  sheet.getCell('A1').value = company;
  sheet.getCell('A1').font = { color: { argb: 'FFFFFFFF' }, bold: true, size: 16 };
  sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002D62' } };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 30;

  sheet.mergeCells('A2:C2');
  sheet.getCell('A2').value = 'Item Requirements';
  sheet.getCell('A2').font = { color: { argb: 'FF32363A' }, bold: true, size: 14 };
  sheet.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4FD' } };
  sheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(2).height = 26;

  sheet.mergeCells('A3:C3');
  sheet.getCell('A3').value = `Reference: ${params.inviteCode} | Supplier: ${params.vendorName}`;
  sheet.getCell('A3').font = { color: { argb: 'FF6A6D70' }, size: 11 };
  sheet.getCell('A3').alignment = { vertical: 'middle', horizontal: 'left' };

  const headerRow = sheet.getRow(5);
  headerRow.values = ['Sr No.', 'Item Code', 'Item Name'];
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { color: { argb: 'FFFFFFFF' }, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002D62' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFB8C4D0' } },
      left: { style: 'thin', color: { argb: 'FFB8C4D0' } },
      bottom: { style: 'thin', color: { argb: 'FFB8C4D0' } },
      right: { style: 'thin', color: { argb: 'FFB8C4D0' } },
    };
  });

  params.items.forEach((item, index) => {
    const row = sheet.getRow(index + 6);
    row.values = [index + 1, item.itemCode, item.itemName];
    row.height = 24;
    row.eachCell((cell, colNumber) => {
      cell.font = { color: { argb: 'FF32363A' }, size: 11 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: index % 2 === 0 ? 'FFFFFFFF' : 'FFF7F9FA' },
      };
      cell.alignment = { vertical: 'middle', horizontal: colNumber === 1 ? 'center' : 'left' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD9D9D9' } },
        left: { style: 'thin', color: { argb: 'FFD9D9D9' } },
        bottom: { style: 'thin', color: { argb: 'FFD9D9D9' } },
        right: { style: 'thin', color: { argb: 'FFD9D9D9' } },
      };
    });
  });

  sheet.getColumn('B').alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getColumn('C').alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
}

function formatAccessReference(vendorEmail: string): string {
  const slug = vendorEmail.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return `HLX-${slug.slice(0, 6) || 'ACCESS'}`;
}

export type EmailSendResult = { ok: true } | { ok: false; error: string };

async function sendMail(
  to: string,
  subject: string,
  html: string,
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>
): Promise<EmailSendResult> {
  if (!isEmailConfigured()) {
    const msg = 'SMTP not configured';
    logger.warn(`Email skipped (${to}): ${msg}`);
    return { ok: false, error: msg };
  }
  try {
    await transporter.sendMail({
      from: `"${company}" <${process.env.EMAIL_FROM}>`,
      to,
      subject,
      html,
      attachments: attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })),
    });
    logger.info(`Email sent to ${to}: ${subject}`);
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Email failed to ${to}: ${message}`);
    return { ok: false, error: message };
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

/** SAP Fiori–style procurement email shell */
function buildSapProcurementEmail(params: {
  badge: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaHref: string;
  footerNote?: string;
}): string {
  const safeCompany = escapeHtml(company);
  const safePortal = escapeHtml(vendorPortal);
  const safeBadge = escapeHtml(params.badge);
  const safeCta = escapeHtml(params.ctaHref);
  const safeCtaLabel = escapeHtml(params.ctaLabel);
  const year = new Date().getFullYear();
  const footerNote = params.footerNote
    ? `<p style="margin:16px 0 0;font-size:12px;color:#6a6d70;line-height:1.5;">${params.footerNote}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/></head>
<body style="margin:0;padding:0;background:#e8edf2;font-family:'Segoe UI',Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#e8edf2;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fff;border-radius:2px;box-shadow:0 4px 24px rgba(0,45,98,0.12);">
<tr><td style="background:linear-gradient(135deg,#002d62,#004b8d 50%,#0070c0);padding:28px 32px;">
<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:rgba(255,255,255,0.75);margin-bottom:4px;">Procurement Portal</div>
<div style="font-size:22px;font-weight:600;color:#fff;">${safeCompany}</div>
</td></tr>
<tr><td style="padding:24px 32px 8px;">
<div style="display:inline-block;background:#e8f4fd;border:1px solid #d1e9ff;border-radius:4px;padding:8px 14px;margin-bottom:16px;">
<span style="font-size:12px;color:#0854a0;font-weight:600;">${safeBadge}</span>
</div>
${params.bodyHtml}
</td></tr>
<tr><td style="padding:8px 32px 28px;" align="center">
<a href="${safeCta}" style="display:inline-block;min-width:280px;padding:14px 32px;background:#0a6ed1;color:#fff;text-decoration:none;font-size:15px;font-weight:600;border-radius:4px;text-align:center;">${safeCtaLabel}</a>
${footerNote}
<p style="margin:20px 0 0;font-size:12px;color:#6a6d70;">Portal: <a href="${safePortal}" style="color:#0070c0;">${safePortal}</a></p>
</td></tr>
<tr><td style="background:#f7f9fa;border-top:1px solid #e5e5e5;padding:16px 32px;">
<p style="margin:0;font-size:11px;color:#89919a;">© ${year} ${safeCompany} · Automated message</p>
</td></tr>
</table></td></tr></table></body></html>`;
}

// ─── Template 1: Existing Vendor RFQ Invitation (SAP style) ───────────────
export async function sendExistingVendorRFQInvite(params: {
  vendorEmail: string;
  vendorName: string;
  rfqNumber: string;
  rfqTitle: string;
  magicLink: string;
  closingDate?: string | null;
  itemCount?: number;
}): Promise<EmailSendResult> {
  const { vendorEmail, vendorName, rfqNumber, rfqTitle, magicLink, closingDate, itemCount } = params;
  const safeVendor = escapeHtml(vendorName);
  const safeRfq = escapeHtml(rfqNumber);
  const safeTitle = escapeHtml(rfqTitle);
  const deadlineRow = closingDate
    ? `<tr><td style="padding:6px 0;font-size:13px;color:#6a6d70;width:130px;">Closing date</td><td style="padding:6px 0;font-size:14px;color:#32363a;font-weight:600;">${escapeHtml(closingDate)}</td></tr>`
    : '';
  const itemsRow =
    itemCount != null
      ? `<tr><td style="padding:6px 0;font-size:13px;color:#6a6d70;">Line items</td><td style="padding:6px 0;font-size:14px;color:#32363a;font-weight:600;">${itemCount}</td></tr>`
      : '';

  const bodyHtml = `
<p style="margin:0 0 8px;font-size:13px;color:#6a6d70;">Dear ${safeVendor},</p>
<p style="margin:0 0 20px;font-size:15px;color:#32363a;line-height:1.65;">
  You are invited to submit a quotation. Open the vendor portal to review line items and respond before the deadline.
</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f9fa;border:1px solid #d9d9d9;border-radius:4px;">
<tr><td style="padding:14px 20px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
<tr><td style="padding:6px 0;font-size:13px;color:#6a6d70;width:130px;">RFQ number</td><td style="padding:6px 0;font-size:14px;color:#0070c0;font-weight:600;font-family:Consolas,monospace;">${safeRfq}</td></tr>
<tr><td style="padding:6px 0;font-size:13px;color:#6a6d70;">Title</td><td style="padding:6px 0;font-size:14px;color:#32363a;font-weight:600;">${safeTitle}</td></tr>
${itemsRow}${deadlineRow}
</table></td></tr></table>`;

  const html = buildSapProcurementEmail({
    badge: 'NEW RFQ INVITATION',
    bodyHtml,
    ctaLabel: 'Open RFQ in Vendor Portal',
    ctaHref: magicLink,
    footerNote:
      'This secure link signs you in automatically (valid 24 hours). You will also see this RFQ under <strong>My RFQs</strong> and in portal notifications.',
  });

  return sendMail(
    vendorEmail,
    `[${company}] RFQ Invitation ${rfqNumber} — ${rfqTitle}`,
    html
  );
}

// ─── Template 2: New Vendor Invitation (Accept/Decline) ──────────────────
export async function sendNewVendorInvitation(params: {
  vendorEmail: string;
  vendorName: string;
  rfqNumber: string;
  rfqTitle: string;
  acceptLink: string;
  declineLink: string;
}): Promise<EmailSendResult> {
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
  return sendMail(vendorEmail, `Invitation to Participate: RFQ ${rfqNumber} — ${rfqTitle}`, html);
}

// ─── Template 2b: Vendor onboarding — SAP-style invitation with Accept / Decline ─
export async function sendVendorOnboardingInvitation(params: {
  vendorEmail: string;
  vendorName: string;
  contactPerson?: string;
  inviteCode: string;
  acceptLink: string;
  declineLink: string;
  notes?: string;
  items?: OnboardingInvitationItem[];
}): Promise<EmailSendResult> {
  const { vendorEmail, vendorName, contactPerson, inviteCode, acceptLink, declineLink, notes } = params;
  const recipient = escapeHtml(contactPerson || vendorName);
  const safeCompany = escapeHtml(company);
  const safeVendor = escapeHtml(vendorName);
  const safeInviteCode = escapeHtml(inviteCode);
  const safeAcceptLink = escapeHtml(acceptLink);
  const safeDeclineLink = escapeHtml(declineLink);
  const safePortal = escapeHtml(vendorPortal);
  const safeNotes = notes ? escapeHtml(notes) : '';
  const items = (params.items || [])
    .map((item) => ({ itemCode: item.itemCode.trim(), itemName: item.itemName.trim() }))
    .filter((item) => item.itemCode && item.itemName);
  const year = new Date().getFullYear();
  const itemsRows = items
    .map(
      (item, index) => `<tr>
        <td style="padding:8px 10px;border-top:1px solid #e5e5e5;font-size:13px;color:#6a6d70;text-align:center;">${index + 1}</td>
        <td style="padding:8px 10px;border-top:1px solid #e5e5e5;font-size:13px;color:#0070c0;font-weight:600;font-family:Consolas,monospace;">${escapeHtml(item.itemCode)}</td>
        <td style="padding:8px 10px;border-top:1px solid #e5e5e5;font-size:13px;color:#32363a;">${escapeHtml(item.itemName)}</td>
      </tr>`
    )
    .join('');
  const itemsSection = items.length
    ? `<tr>
        <td style="padding:6px 0;font-size:13px;color:#6a6d70;vertical-align:top;">Required Items</td>
        <td style="padding:6px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #d9d9d9;border-radius:4px;border-collapse:separate;border-spacing:0;overflow:hidden;">
            <tr>
              <th style="background:#002d62;color:#fff;padding:8px 10px;font-size:12px;text-align:center;width:48px;">Sr</th>
              <th style="background:#002d62;color:#fff;padding:8px 10px;font-size:12px;text-align:left;width:120px;">Item Code</th>
              <th style="background:#002d62;color:#fff;padding:8px 10px;font-size:12px;text-align:left;">Item</th>
            </tr>
            ${itemsRows}
          </table>
          <p style="margin:8px 0 0;font-size:12px;color:#6a6d70;">The same item list is attached as an Excel workbook.</p>
        </td>
      </tr>`
    : '';
  const attachments = items.length
    ? [
        {
          filename: `Items_Requirements_${inviteCode}.xlsx`,
          content: await buildOnboardingItemsWorkbook({ inviteCode, vendorName, items }),
        },
      ]
    : undefined;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Supplier Invitation — ${safeCompany}</title>
</head>
<body style="margin:0;padding:0;background-color:#e8edf2;font-family:'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#e8edf2;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:2px;overflow:hidden;box-shadow:0 4px 24px rgba(0,45,98,0.12);">
          <!-- SAP-style header bar -->
          <tr>
            <td style="background:linear-gradient(135deg,#002d62 0%,#004b8d 50%,#0070c0 100%);padding:0;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="padding:28px 32px 24px;">
                    <table role="presentation" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="vertical-align:middle;padding-right:14px;">
                          <div style="width:44px;height:44px;background:rgba(255,255,255,0.15);border-radius:4px;text-align:center;line-height:44px;font-size:20px;color:#fff;font-weight:700;">H</div>
                        </td>
                        <td style="vertical-align:middle;">
                          <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:rgba(255,255,255,0.75);margin-bottom:4px;">Procurement Portal</div>
                          <div style="font-size:22px;font-weight:600;color:#ffffff;line-height:1.2;">${safeCompany}</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 32px 20px;">
                    <div style="display:inline-block;background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.25);border-radius:4px;padding:8px 14px;">
                      <span style="font-size:12px;color:#fff;font-weight:600;">SUPPLIER ONBOARDING INVITATION</span>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:32px 32px 8px;">
              <p style="margin:0 0 8px;font-size:13px;color:#6a6d70;">Dear ${recipient},</p>
              <p style="margin:0 0 20px;font-size:15px;color:#32363a;line-height:1.65;">
                <strong>${safeCompany}</strong> invites <strong>${safeVendor}</strong> to register as an approved supplier in our enterprise procurement system.
              </p>
            </td>
          </tr>
          <!-- Details panel -->
          <tr>
            <td style="padding:8px 32px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f9fa;border:1px solid #d9d9d9;border-radius:4px;">
                <tr>
                  <td style="padding:16px 20px;border-bottom:1px solid #e5e5e5;">
                    <span style="font-size:11px;font-weight:600;color:#6a6d70;text-transform:uppercase;letter-spacing:0.5px;">Invitation Details</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;width:140px;vertical-align:top;">Company</td>
                        <td style="padding:6px 0;font-size:14px;color:#32363a;font-weight:600;">${safeVendor}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Reference ID</td>
                        <td style="padding:6px 0;font-size:14px;color:#0070c0;font-weight:600;font-family:Consolas,monospace;">${safeInviteCode}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Valid until</td>
                        <td style="padding:6px 0;font-size:14px;color:#32363a;">7 calendar days from receipt</td>
                      </tr>
                      ${safeNotes ? `<tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;vertical-align:top;">Remarks</td>
                        <td style="padding:6px 0;font-size:14px;color:#32363a;line-height:1.5;">${safeNotes}</td>
                      </tr>` : ''}
                      ${itemsSection}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Instructions -->
          <tr>
            <td style="padding:0 32px 24px;">
              <p style="margin:0 0 12px;font-size:14px;color:#32363a;line-height:1.6;">
                Please review this invitation and select one of the options below. If you accept, our procurement team will validate your profile; upon approval you will receive portal login credentials by email.
              </p>
            </td>
          </tr>
          <!-- CTA buttons -->
          <tr>
            <td style="padding:8px 32px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center" style="padding-bottom:12px;">
                    <a href="${safeAcceptLink}" style="display:inline-block;min-width:220px;padding:14px 32px;background:#107e3e;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;border-radius:4px;text-align:center;box-shadow:0 2px 6px rgba(16,126,62,0.35);">✓&nbsp; Accept Invitation</a>
                  </td>
                </tr>
                <tr>
                  <td align="center">
                    <a href="${safeDeclineLink}" style="display:inline-block;min-width:220px;padding:12px 32px;background:#ffffff;color:#bb0000;text-decoration:none;font-size:14px;font-weight:600;border-radius:4px;text-align:center;border:2px solid #bb0000;">✕&nbsp; Decline Invitation</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Secondary info -->
          <tr>
            <td style="padding:0 32px 28px;">
              <p style="margin:0;font-size:12px;color:#6a6d70;line-height:1.5;">
                If the buttons do not work, copy this link into your browser to accept:<br/>
                <a href="${safeAcceptLink}" style="color:#0070c0;word-break:break-all;">${safeAcceptLink}</a>
              </p>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background:#f7f9fa;border-top:1px solid #e5e5e5;padding:20px 32px;">
              <p style="margin:0 0 8px;font-size:11px;color:#6a6d70;line-height:1.5;">
                This message was sent by ${safeCompany} Procurement. Confidential — intended only for the named recipient.
              </p>
              <p style="margin:0;font-size:11px;color:#89919a;">
                © ${year} ${safeCompany} · Vendor Portal: <a href="${safePortal}" style="color:#0070c0;">${safePortal}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return sendMail(
    vendorEmail,
    `[${company}] Supplier Onboarding Invitation — ${inviteCode}`,
    html,
    attachments
  );
}

// ─── Template 3: Vendor Approval — Portal credentials (SAP-style) ───────────
export async function sendVendorApprovalCredentials(params: {
  vendorEmail: string;
  vendorName: string;
  tempPassword: string;
  rfqNumber?: string;
  contactPerson?: string;
}): Promise<EmailSendResult> {
  const { vendorEmail, vendorName, tempPassword, rfqNumber, contactPerson } = params;
  const recipient = escapeHtml(contactPerson || vendorName);
  const safeCompany = escapeHtml(company);
  const safeVendor = escapeHtml(vendorName);
  const safeEmail = escapeHtml(vendorEmail);
  const safePassword = escapeHtml(tempPassword);
  const safePortal = escapeHtml(vendorPortal);
  const accessRef = formatAccessReference(vendorEmail);
  const year = new Date().getFullYear();

  const rfqRow = rfqNumber
    ? `<tr>
        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Related RFQ</td>
        <td style="padding:6px 0;font-size:14px;color:#32363a;font-weight:600;">#${escapeHtml(rfqNumber)}</td>
      </tr>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Vendor Portal Access — ${safeCompany}</title>
</head>
<body style="margin:0;padding:0;background-color:#e8edf2;font-family:'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#e8edf2;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:2px;overflow:hidden;box-shadow:0 4px 24px rgba(0,45,98,0.12);">
          <tr>
            <td style="background:linear-gradient(135deg,#002d62 0%,#004b8d 50%,#0070c0 100%);padding:0;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="padding:28px 32px 24px;">
                    <table role="presentation" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="vertical-align:middle;padding-right:14px;">
                          <div style="width:44px;height:44px;background:rgba(255,255,255,0.15);border-radius:4px;text-align:center;line-height:44px;font-size:20px;color:#fff;font-weight:700;">H</div>
                        </td>
                        <td style="vertical-align:middle;">
                          <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:rgba(255,255,255,0.75);margin-bottom:4px;">Procurement Portal</div>
                          <div style="font-size:22px;font-weight:600;color:#ffffff;line-height:1.2;">${safeCompany}</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 32px 20px;">
                    <div style="display:inline-block;background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.25);border-radius:4px;padding:8px 14px;">
                      <span style="font-size:12px;color:#fff;font-weight:600;">VENDOR PORTAL ACCESS CREDENTIALS</span>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 8px;">
              <p style="margin:0 0 8px;font-size:13px;color:#6a6d70;">Dear ${recipient},</p>
              <p style="margin:0 0 20px;font-size:15px;color:#32363a;line-height:1.65;">
                Your supplier account for <strong>${safeVendor}</strong> has been <strong>approved</strong> by <strong>${safeCompany}</strong>.
                Use the credentials below to sign in to the vendor portal and manage RFQs, quotations, and purchase orders.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 32px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f9fa;border:1px solid #d9d9d9;border-radius:4px;">
                <tr>
                  <td style="padding:16px 20px;border-bottom:1px solid #e5e5e5;">
                    <span style="font-size:11px;font-weight:600;color:#6a6d70;text-transform:uppercase;letter-spacing:0.5px;">Portal Access Details</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;width:140px;vertical-align:top;">Company</td>
                        <td style="padding:6px 0;font-size:14px;color:#32363a;font-weight:600;">${safeVendor}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Reference ID</td>
                        <td style="padding:6px 0;font-size:14px;color:#0070c0;font-weight:600;font-family:Consolas,monospace;">${accessRef}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Portal URL</td>
                        <td style="padding:6px 0;font-size:14px;color:#0070c0;">
                          <a href="${safePortal}" style="color:#0070c0;text-decoration:none;word-break:break-all;">${safePortal}</a>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Login (Email)</td>
                        <td style="padding:6px 0;font-size:14px;color:#32363a;font-weight:600;">${safeEmail}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;vertical-align:top;">Password</td>
                        <td style="padding:6px 0;font-size:15px;color:#32363a;font-weight:700;font-family:Consolas,'Courier New',monospace;letter-spacing:0.5px;background:#fff;border:1px solid #d9d9d9;border-radius:3px;padding:8px 12px;display:inline-block;">${safePassword}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Account status</td>
                        <td style="padding:6px 0;font-size:14px;color:#107e3e;font-weight:600;">Active — Approved</td>
                      </tr>
                      ${rfqRow}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 24px;">
              <p style="margin:0 0 12px;font-size:14px;color:#32363a;line-height:1.6;">
                <strong>Sign-in steps:</strong> Open the portal URL, select the <strong>Vendor</strong> tab on the login page,
                then enter your email and password exactly as shown above. Keep this password confidential.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 32px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center">
                    <a href="${safePortal}" style="display:inline-block;min-width:260px;padding:14px 32px;background:#107e3e;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;border-radius:4px;text-align:center;box-shadow:0 2px 6px rgba(16,126,62,0.35);">&#10003;&nbsp; Login to Vendor Portal</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 28px;">
              <p style="margin:0;font-size:12px;color:#6a6d70;line-height:1.5;">
                If the button does not work, open this link in your browser:<br/>
                <a href="${safePortal}" style="color:#0070c0;word-break:break-all;">${safePortal}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f7f9fa;border-top:1px solid #e5e5e5;padding:20px 32px;">
              <p style="margin:0 0 8px;font-size:11px;color:#6a6d70;line-height:1.5;">
                This message was sent by ${safeCompany} Procurement. Confidential — intended only for the named recipient.
                Do not share your portal password.
              </p>
              <p style="margin:0;font-size:11px;color:#89919a;">
                © ${year} ${safeCompany} · Vendor Portal: <a href="${safePortal}" style="color:#0070c0;">${safePortal}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return sendMail(
    vendorEmail,
    `[${company}] Vendor Portal Login Credentials — ${accessRef}`,
    html
  );
}

// ─── Template 3b: Vendor approved — set your own password (secure link) ───
export async function sendVendorPasswordSetupEmail(params: {
  vendorEmail: string;
  vendorName: string;
  setupLink: string;
  expiresAt: Date;
}): Promise<EmailSendResult> {
  const { vendorEmail, vendorName, setupLink, expiresAt } = params;
  const safeCompany = escapeHtml(company);
  const safeVendor = escapeHtml(vendorName);
  const safeEmail = escapeHtml(vendorEmail);
  const safeLink = escapeHtml(setupLink);
  const safePortal = escapeHtml(vendorPortal);
  const accessRef = formatAccessReference(vendorEmail);
  const year = new Date().getFullYear();
  const expiryStr = escapeHtml(
    expiresAt.toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  );

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Set Your Vendor Portal Password — ${safeCompany}</title>
</head>
<body style="margin:0;padding:0;background-color:#e8edf2;font-family:'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#e8edf2;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:2px;overflow:hidden;box-shadow:0 4px 24px rgba(0,45,98,0.12);">
          <tr>
            <td style="background:linear-gradient(135deg,#002d62 0%,#004b8d 50%,#0070c0 100%);padding:28px 32px;">
              <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:rgba(255,255,255,0.75);margin-bottom:4px;">Procurement Portal</div>
              <div style="font-size:22px;font-weight:600;color:#ffffff;">${safeCompany}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 8px;">
              <p style="margin:0 0 8px;font-size:13px;color:#6a6d70;">Dear ${safeVendor},</p>
              <p style="margin:0 0 20px;font-size:15px;color:#32363a;line-height:1.65;">
                Your supplier account has been <strong>approved</strong>. Create your own portal password using the secure link below.
                No one at ${safeCompany} can see the password you choose.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 32px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f9fa;border:1px solid #d9d9d9;border-radius:4px;">
                <tr>
                  <td style="padding:14px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;width:140px;">Login email</td>
                        <td style="padding:6px 0;font-size:14px;color:#32363a;font-weight:600;">${safeEmail}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Reference</td>
                        <td style="padding:6px 0;font-size:14px;color:#0070c0;font-family:Consolas,monospace;">${accessRef}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0;font-size:13px;color:#6a6d70;">Link expires</td>
                        <td style="padding:6px 0;font-size:14px;color:#32363a;">${expiryStr}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 32px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center">
                    <a href="${safeLink}" style="display:inline-block;min-width:280px;padding:14px 32px;background:#107e3e;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;border-radius:4px;text-align:center;">Set Your Portal Password</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 28px;">
              <p style="margin:0;font-size:12px;color:#6a6d70;line-height:1.5;">
                After setting your password, sign in at the vendor portal with your email and password.
                You can change your password anytime from your profile while logged in.<br/><br/>
                If the button does not work, copy this link:<br/>
                <a href="${safeLink}" style="color:#0070c0;word-break:break-all;">${safeLink}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f7f9fa;border-top:1px solid #e5e5e5;padding:20px 32px;">
              <p style="margin:0;font-size:11px;color:#89919a;">
                © ${year} ${safeCompany} · <a href="${safePortal}" style="color:#0070c0;">${safePortal}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return sendMail(
    vendorEmail,
    `[${company}] Set Your Vendor Portal Password — ${accessRef}`,
    html
  );
}

// ─── Template 4: Vendor Rejection ────────────────────────────────────────
export async function sendVendorRejection(params: {
  vendorEmail: string;
  vendorName: string;
  reason?: string;
}): Promise<EmailSendResult> {
  const { vendorEmail, vendorName, reason } = params;
  const html = baseLayout(`
    <p>Dear <strong>${vendorName}</strong>,</p>
    <p>Thank you for your interest in partnering with <strong>${company}</strong>.</p>
    <p>After reviewing your application, we regret to inform you that your vendor registration has not been approved at this time.</p>
    ${reason ? `<div class="info-box"><strong>Reason:</strong> ${reason}</div>` : ''}
    <p>If you believe this is an error or would like to reapply in the future, please contact our procurement team.</p>
  `);
  return sendMail(vendorEmail, `Vendor Registration Update — ${company}`, html);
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
}): Promise<EmailSendResult> {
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
  return sendMail(vendorEmail, `Purchase Order #${poNumber} — ${company}`, html);
}

// ─── Template 6: PO Info Copy (CC Vendors) ───────────────────────────────
export async function sendPOInfoCopy(params: {
  vendorEmail: string;
  vendorName: string;
  poNumber: string;
  rfqNumber: string;
  winningVendorName: string;
}): Promise<EmailSendResult> {
  const { vendorEmail, vendorName, poNumber, rfqNumber, winningVendorName } = params;
  const html = baseLayout(`
    <p>Dear <strong>${vendorName}</strong>,</p>
    <p>This is an informational notification regarding RFQ <strong>#${rfqNumber}</strong>.</p>
    <div class="info-box">
      The Purchase Order <strong>#${poNumber}</strong> for this RFQ has been awarded to <strong>${winningVendorName}</strong>.
    </div>
    <p>Thank you for participating in the quotation process. We value your engagement and look forward to working with you on future opportunities.</p>
  `);
  return sendMail(vendorEmail, `RFQ #${rfqNumber} — Purchase Order Award Notification`, html);
}
