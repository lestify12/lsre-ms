import "server-only";

/**
 * Settings for the webmail app (email.<domain>): it reads mail over IMAP and sends over SMTP with each person's
 * own mailbox address and password. The servers default to the ones LSRE already sends from (SMTP_HOST).
 *
 *   WEBMAIL_IMAP_HOST / WEBMAIL_IMAP_PORT   default SMTP_HOST / 993 (TLS)
 *   WEBMAIL_SMTP_HOST / WEBMAIL_SMTP_PORT   default SMTP_HOST / SMTP_PORT or 465
 *   WEBMAIL_DOMAIN                           only addresses at this domain may sign in (recommended)
 */
export function webmailConfig() {
  const base = process.env.SMTP_HOST?.trim() ?? "";
  const imapHost = process.env.WEBMAIL_IMAP_HOST?.trim() || base;
  const smtpHost = process.env.WEBMAIL_SMTP_HOST?.trim() || base;
  return {
    imapHost,
    imapPort: Number(process.env.WEBMAIL_IMAP_PORT || 993),
    smtpHost,
    smtpPort: Number(process.env.WEBMAIL_SMTP_PORT || process.env.SMTP_PORT || 465),
    domain: process.env.WEBMAIL_DOMAIN?.trim().toLowerCase().replace(/^@/, "") || null,
    enabled: Boolean(imapHost && smtpHost),
  };
}

export function allowedAddress(email: string): boolean {
  const { domain } = webmailConfig();
  return !domain || email.endsWith(`@${domain}`);
}
