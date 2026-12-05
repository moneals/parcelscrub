import type { EmailClient } from '@azure/communication-email';
import type { Logger } from 'pino';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface IEmailSender {
  send(message: EmailMessage): Promise<boolean>;
}

/** ACS Email — never throws (Enhancement). */
export class AcsEmailSender implements IEmailSender {
  constructor(
    private readonly client: EmailClient,
    private readonly sender: string,
    private readonly log: Logger,
  ) {}
  async send(m: EmailMessage): Promise<boolean> {
    try {
      const poller = await this.client.beginSend({
        senderAddress: this.sender,
        content: { subject: m.subject, html: m.html, plainText: m.text },
        recipients: { to: [{ address: m.to }] },
      });
      return (await poller.pollUntilDone()).status === 'Succeeded';
    } catch (err) {
      this.log.warn({ err, subject: m.subject }, 'ACS send failed');
      return false;
    }
  }
}

export class LogOnlyEmailSender implements IEmailSender {
  constructor(private readonly log: Logger) {}
  async send(m: EmailMessage): Promise<boolean> {
    this.log.info({ to: m.to, subject: m.subject }, 'email (log-only fallback)');
    return true;
  }
}
