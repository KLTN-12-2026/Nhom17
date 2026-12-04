//src\lib\email.ts
import nodemailer from "nodemailer";

function createSmtpTransporter() {
  const host = process.env.SMTP_HOST?.trim() || "";
  const port = Number(process.env.SMTP_PORT);
  const user = process.env.SMTP_USER?.trim() || "";
  const rawPass = process.env.SMTP_PASS || "";
  const pass = host.toLowerCase().includes("gmail.com")
    ? rawPass.replace(/\s+/g, "")
    : rawPass.trim();
  const from = process.env.SMTP_FROM?.trim() || "";

  if (!host || !Number.isInteger(port) || !user || !pass || !from) {
    throw new Error("SMTP environment variables are not configured");
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  return { transporter, from };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendPasswordResetEmail(to: string, resetUrl: string) {
  const { transporter, from } = createSmtpTransporter();

  await transporter.sendMail({
    from,
    to,
    subject: "Reset your Adaptive Quiz password",
    text: `We received a request to reset your password. Open this link within 20 minutes:\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>We received a request to reset your password.</p><p><a href="${resetUrl}">Reset your password</a></p><p>This link expires in 20 minutes. If you did not request this, you can ignore this email.</p>`,
  });
}

export async function sendRegistrationOtpEmail(
  to: string,
  recipientName: string,
  otpCode: string,
) {
  const { transporter, from } = createSmtpTransporter();
  const safeName = escapeHtml(recipientName.trim() || "bạn");

  await transporter.sendMail({
    from,
    to,
    subject: "Mã xác thực đăng ký tài khoản PQP AI-Quizz",
    text: `Xin chào ${recipientName.trim() || "bạn"},\n\nMã OTP xác thực email đăng ký tài khoản PQP AI-Quizz của bạn là: ${otpCode}\n\nMã có hiệu lực trong vòng 10 phút. Vui lòng không chia sẻ mã này với bất kỳ ai.\n\nNếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
        <h2 style="margin: 0 0 12px; color: #0f172a; font-size: 20px;">Xác thực email đăng ký tài khoản</h2>
        <p style="margin: 0 0 16px; color: #334155; font-size: 14px; line-height: 1.6;">
          Xin chào <strong>${safeName}</strong>,<br/>
          Vui lòng nhập mã OTP gồm 6 chữ số bên dưới để xác nhận địa chỉ email chính chủ và hoàn tất đăng ký tại <strong>PQP AI-Quizz</strong>:
        </p>
        <div style="margin: 20px 0; padding: 16px; text-align: center; background-color: #f1f5f9; border-radius: 10px; letter-spacing: 8px; font-size: 28px; font-weight: 700; color: #1d4ed8;">
          ${otpCode}
        </div>
        <p style="margin: 0 0 8px; color: #475569; font-size: 13px; line-height: 1.5;">
          Mã OTP có hiệu lực trong vòng <strong>10 phút</strong>. Không chia sẻ mã này cho người khác.
        </p>
        <p style="margin: 0; color: #94a3b8; font-size: 12px;">
          Nếu bạn không yêu cầu đăng ký tài khoản, bạn có thể bỏ qua email này.
        </p>
      </div>
    `,
  });
}
