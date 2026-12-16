import "server-only";

/**
 * HTML for outgoing email: one simple, formal layout (white card on a light grey page, black and grey text)
 * that mail apps on phones and desktops show the same way. Tables and inline styles only, because most mail
 * apps ignore style sheets. Every message also keeps its plain-text version for apps that don't show HTML.
 */

const COMPANY = "Luxe Signature Real Estate";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Plain text to HTML paragraphs: blank lines split paragraphs, web addresses become links. */
function paragraphs(text: string): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((para) => {
      const html = escapeHtml(para)
        .replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:#18181b;text-decoration:underline;word-break:break-all">${url}</a>`)
        .replace(/\n/g, "<br>");
      return `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:#3f3f46">${html}</p>`;
    })
    .join("");
}

type Layout = {
  /** Short line shown by mail apps next to the subject in the inbox. */
  preheader: string;
  heading: string;
  /** Already-escaped HTML for the body. */
  bodyHtml: string;
  footnote?: string;
  rtl?: boolean;
  /** Company name in the header and footer (the sign-in code email names its own). */
  company?: string;
  /** Footer address line. */
  place?: string;
};

function layout({ preheader, heading, bodyHtml, footnote, rtl, company = COMPANY, place = "Dubai, UAE" }: Layout): string {
  const dir = rtl ? "rtl" : "ltr";
  const align = rtl ? "right" : "left";
  return `<!DOCTYPE html>
<html lang="${rtl ? "ar" : "en"}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 16px;font-family:${FONT};font-size:12px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:#18181b;text-align:${align}" dir="${dir}">${escapeHtml(company)}</td></tr>
<tr><td style="background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;padding:32px;font-family:${FONT};text-align:${align}" dir="${dir}">
<h1 style="margin:0 0 20px;font-size:20px;line-height:28px;font-weight:600;color:#09090b">${escapeHtml(heading)}</h1>
${bodyHtml}
</td></tr>
${footnote ? `<tr><td style="padding:16px 4px 0;font-family:${FONT};font-size:12px;line-height:18px;color:#71717a;text-align:${align}" dir="${dir}">${escapeHtml(footnote)}</td></tr>` : ""}
<tr><td style="padding:16px 4px 0;font-family:${FONT};font-size:12px;line-height:18px;color:#a1a1aa;text-align:${align}" dir="${dir}">${escapeHtml(company)}<br>${escapeHtml(place)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** The staff sign-in code email. */
export function signInCodeEmail(input: {
  heading: string;
  greeting: string;
  intro: string;
  code: string;
  expiry: string;
  securityTitle: string;
  security: string;
  company: string;
  rtl?: boolean;
}): string {
  const bodyHtml = `
<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:#3f3f46">${escapeHtml(input.greeting)}</p>
<p style="margin:0 0 20px;font-size:15px;line-height:24px;color:#3f3f46">${escapeHtml(input.intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">
<tr><td align="center" style="background:#f4f4f5;border-radius:6px;padding:20px 12px">
<span dir="ltr" style="font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:34px;line-height:40px;font-weight:600;letter-spacing:10px;color:#09090b">${escapeHtml(input.code)}</span>
</td></tr>
</table>
<p style="margin:0 0 24px;font-size:14px;line-height:22px;color:#71717a">${escapeHtml(input.expiry)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="border-top:1px solid #e4e4e7;padding-top:20px">
<p style="margin:0 0 6px;font-size:13px;line-height:20px;font-weight:600;color:#18181b">${escapeHtml(input.securityTitle)}</p>
<p style="margin:0;font-size:13px;line-height:20px;color:#71717a">${escapeHtml(input.security)}</p>
</td></tr>
</table>`;
  return layout({
    preheader: input.intro,
    heading: input.heading,
    bodyHtml,
    rtl: input.rtl,
    company: input.company,
    place: input.rtl ? "دبي، الإمارات العربية المتحدة" : "Dubai, UAE",
  });
}

/** Any other message: its plain text, laid out the same way. */
export function textEmailHtml(subject: string, text: string): string {
  const rtl = /[؀-ۿ]/.test(text);
  return layout({ preheader: text.trim().split("\n")[0] ?? subject, heading: subject, bodyHtml: paragraphs(text), rtl });
}
