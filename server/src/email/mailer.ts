import { passwordChangedEmail, passwordResetEmail, verificationEmail } from "./template.js";

export interface Mailer {
  sendOtp(to: string, code: string): Promise<void>;
  sendPasswordReset(to: string, resetUrl: string): Promise<void>;
  sendPasswordChanged(to: string): Promise<void>;
}

export class RecordingMailer implements Mailer {
  readonly sent: { to: string; code: string }[] = [];
  readonly passwordResetSent: { to: string; resetUrl: string }[] = [];
  readonly passwordChangedSent: { to: string }[] = [];
  fail = false;

  async sendOtp(to: string, code: string) {
    if (this.fail) {
      throw new Error("Brevo rejected the send request");
    }
    this.sent.push({ to, code });
  }

  async sendPasswordReset(to: string, resetUrl: string) {
    if (this.fail) {
      throw new Error("Brevo rejected the send request");
    }
    this.passwordResetSent.push({ to, resetUrl });
  }

  async sendPasswordChanged(to: string) {
    if (this.fail) {
      throw new Error("Brevo rejected the send request");
    }
    this.passwordChangedSent.push({ to });
  }
}

export class BrevoMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly senderEmail: string,
    private readonly senderName: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async sendOtp(to: string, code: string) {
    await this.send(to, verificationEmail(code));
  }

  async sendPasswordReset(to: string, resetUrl: string) {
    await this.send(to, passwordResetEmail(resetUrl));
  }

  async sendPasswordChanged(to: string) {
    await this.send(to, passwordChangedEmail());
  }

  private async send(to: string, message: { subject: string; textContent: string; htmlContent: string }) {
    const response = await this.fetchImpl("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "api-key": this.apiKey,
      },
      body: JSON.stringify({
        sender: { email: this.senderEmail, name: this.senderName },
        to: [{ email: to }],
        subject: message.subject,
        textContent: message.textContent,
        htmlContent: message.htmlContent,
      }),
    });

    if (!response.ok) {
      throw new Error(`Brevo rejected the send request (${response.status})`);
    }
  }
}

export function isPlaceholder(value: string | undefined) {
  return !value || value.startsWith("<") || value.endsWith(">");
}
