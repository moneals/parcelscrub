import type { EmailClient } from '@azure/communication-email';
import type { Logger } from 'pino';
import type { EmailMessage, IEmailService } from './interfaces/IEmailService.js';

/** Azure Communication Services Email. Never throws — Enhancement service (resilience rule). */
export class AcsEmailService implements IEmailService {
  constructor(
    private readonly client: EmailClient,
    private readonly sender: string,
    private readonly log: Logger,
  ) {}

  async send(message: EmailMessage): Promise<boolean> {
    try {
      const poller = await this.client.beginSend({
        senderAddress: this.sender,
        content: { subject: message.subject, html: message.html, plainText: message.text },
        recipients: { to: [{ address: message.to }] },
      });
      const result = await poller.pollUntilDone();
      return result.status === 'Succeeded';
    } catch (err) {
      this.log.warn({ err, subject: message.subject }, 'ACS email send failed (degraded)');
      return false;
    }
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }
}

/** Fallback when ACS is not configured: logs the message so local flows remain testable. */
export class LogOnlyEmailService implements IEmailService {
  constructor(private readonly log: Logger) {}
  async send(message: EmailMessage): Promise<boolean> {
    this.log.info({ to: message.to, subject: message.subject, text: message.text }, 'email (log-only fallback)');
    return true;
  }
  async healthCheck(): Promise<boolean> {
    return false;
  }
}
