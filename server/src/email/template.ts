import { OTP_TTL_SECONDS, PASSWORD_RESET_TTL_SECONDS } from "../auth/crypto.js";

const ACCENT = "#d5d184";
const PAGE = "#f3efe4";
const CARD = "#ffffff";
const INK = "#17352c";
const MUTED = "#5d6e65";

export function verificationEmail(code: string, expiresInSeconds = OTP_TTL_SECONDS) {
  const safeCode = escapeHtml(code);
  const expiresIn = expiryPhrase(expiresInSeconds);
  const sentence = `Your Rally Pal verification code is ${code}. It expires in ${expiresIn}.`;
  return {
    subject: "Your Rally Pal verification code",
    textContent: sentence,
    htmlContent: htmlMessage(safeCode, escapeHtml(sentence)),
  };
}

export function passwordResetEmail(resetUrl: string, expiresInSeconds = PASSWORD_RESET_TTL_SECONDS) {
  const expiresIn = expiryPhrase(expiresInSeconds);
  const sentence = `Reset your Rally Pal password using the link below. It expires in ${expiresIn}.`;
  return {
    subject: "Reset your Rally Pal password",
    textContent: `${sentence}\n\nReset password: ${resetUrl}\n\nIf you did not request a password reset, you can ignore this email.`,
    htmlContent: htmlActionMessage({
      title: "Reset your Rally Pal password",
      sentence: escapeHtml(sentence),
      actionLabel: "Reset password",
      actionUrl: escapeHtml(resetUrl),
      footnote: "If you did not request a password reset, you can ignore this email.",
    }),
  };
}

export function passwordChangedEmail() {
  const sentence = "Your Rally Pal password was changed.";
  return {
    subject: "Your Rally Pal password was changed",
    textContent: `${sentence}\n\nIf this was you, no action is needed. If you did not change your password, reset your password from the sign-in page.`,
    htmlContent: htmlActionMessage({
      title: "Your Rally Pal password was changed",
      sentence: escapeHtml(sentence),
      footnote: "If this was you, no action is needed. If you did not change your password, reset your password from the sign-in page.",
    }),
  };
}

function expiryPhrase(expiresInSeconds: number) {
  const minutes = Math.max(1, Math.round(expiresInSeconds / 60));
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

function htmlMessage(code: string, sentence: string) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Your Rally Pal verification code</title>
  <style>
    @media only screen and (max-width: 480px) {
      .card { width: 100% !important; }
      .code { font-size: 28px !important; letter-spacing: 0.18em !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${PAGE};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:${CARD};border-radius:16px;">
          <tr>
            <td style="height:8px;background:${ACCENT};border-radius:16px 16px 0 0;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:32px 28px 28px;font-family:Georgia, 'Times New Roman', serif;color:${INK};">
              <p style="margin:0 0 20px;font-size:28px;line-height:1;font-style:italic;">Rally Pal</p>
              <p style="margin:0 0 24px;font-family:'Segoe UI', Helvetica, Arial, sans-serif;font-size:16px;line-height:1.5;color:${MUTED};">${sentence}</p>
              <p class="code" style="margin:0;padding:18px 12px;background:${ACCENT};border-radius:12px;font-family:'Segoe UI', Helvetica, Arial, sans-serif;font-size:36px;line-height:1.2;font-weight:700;letter-spacing:0.28em;text-align:center;color:${INK};user-select:all;-webkit-user-select:all;">${code}</p>
              <p style="margin:24px 0 0;font-family:'Segoe UI', Helvetica, Arial, sans-serif;font-size:14px;line-height:1.5;color:${MUTED};">If you did not request this code, you can ignore this email.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function htmlActionMessage(input: {
  title: string;
  sentence: string;
  actionLabel?: string;
  actionUrl?: string;
  footnote: string;
}) {
  const action = input.actionLabel && input.actionUrl
    ? `<p style="margin:0 0 24px;"><a href="${input.actionUrl}" style="display:inline-block;padding:14px 22px;background:${ACCENT};border-radius:999px;font-family:'Segoe UI', Helvetica, Arial, sans-serif;font-size:16px;font-weight:700;color:${INK};text-decoration:none;">${input.actionLabel}</a></p>
              <p style="margin:0 0 24px;font-family:'Segoe UI', Helvetica, Arial, sans-serif;font-size:13px;line-height:1.5;color:${MUTED};word-break:break-all;">${input.actionUrl}</p>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${input.title}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:${CARD};border-radius:16px;">
          <tr>
            <td style="height:8px;background:${ACCENT};border-radius:16px 16px 0 0;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:32px 28px 28px;font-family:Georgia, 'Times New Roman', serif;color:${INK};">
              <p style="margin:0 0 20px;font-size:28px;line-height:1;font-style:italic;">Rally Pal</p>
              <p style="margin:0 0 24px;font-family:'Segoe UI', Helvetica, Arial, sans-serif;font-size:16px;line-height:1.5;color:${MUTED};">${input.sentence}</p>
              ${action}
              <p style="margin:24px 0 0;font-family:'Segoe UI', Helvetica, Arial, sans-serif;font-size:14px;line-height:1.5;color:${MUTED};">${input.footnote}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
