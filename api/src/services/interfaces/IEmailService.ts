export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Enhancement: implementations MUST NOT throw from the constructor or from `send` (return false instead). */
export interface IEmailService {
  send(message: EmailMessage): Promise<boolean>;
  healthCheck(): Promise<boolean>;
}
