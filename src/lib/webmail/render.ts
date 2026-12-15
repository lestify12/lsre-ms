import "server-only";
import sanitizeHtml from "sanitize-html";

/**
 * Makes an email's HTML safe to show. Scripts, forms, frames and event handlers are removed; links open in a new
 * tab; pictures from other sites are held back (they can tell the sender you opened the email) until the reader
 * chooses to show them; pictures sent inside the email (cid:) are loaded from the attachment route. The result is
 * shown in a sandboxed frame that may not run scripts, as a second layer.
 */
export function safeMessageHtml(
  html: string,
  options: { allowRemoteImages: boolean; cidUrl: (cid: string) => string },
): { html: string; blockedImages: number } {
  let blockedImages = 0;
  const clean = sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img", "center", "font", "span", "div", "u", "s", "strike", "hr", "br", "style"]),
    allowedAttributes: {
      "*": ["style", "align", "valign", "width", "height", "bgcolor", "color", "dir", "lang", "title", "class", "border", "cellpadding", "cellspacing", "colspan", "rowspan"],
      a: ["href", "name", "target", "rel"],
      img: ["src", "alt", "width", "height", "style"],
      font: ["face", "size", "color"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel", "cid", "data"],
    allowedSchemesByTag: { img: ["http", "https", "cid", "data"], a: ["http", "https", "mailto", "tel"] },
    allowVulnerableTags: true, // <style>: kept, but url()/@import are removed below
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer nofollow" } }),
      img: (tagName, attribs) => {
        const src = attribs.src ?? "";
        if (src.startsWith("cid:")) return { tagName, attribs: { ...attribs, src: options.cidUrl(src.slice(4)) } };
        if (/^https?:/i.test(src) && !options.allowRemoteImages) {
          blockedImages++;
          return { tagName, attribs: { alt: attribs.alt ?? "", width: attribs.width ?? "", height: attribs.height ?? "", style: "display:none" } };
        }
        if (/^data:/i.test(src) && !/^data:image\/(png|gif|jpe?g|webp);/i.test(src)) return { tagName, attribs: {} };
        return { tagName, attribs };
      },
    },
  });
  // Remote resources inside CSS (backgrounds, fonts, @import) unless pictures are allowed.
  const noCssUrls = options.allowRemoteImages
    ? clean.replace(/@import[^;]*;?/gi, "")
    : clean.replace(/@import[^;]*;?/gi, "").replace(/url\(\s*['"]?\s*https?:[^)]*\)/gi, "none");
  return { html: noCssUrls, blockedImages };
}

/** A complete document for the reading frame, with its own content policy. */
export function messageDocument(body: string, allowRemoteImages: boolean): string {
  const img = allowRemoteImages ? "img-src 'self' data: https: http:;" : "img-src 'self' data:;";
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; ${img} style-src 'unsafe-inline'; font-src data:;">
<base target="_blank">
<style>html,body{margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#18181b;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}blockquote{margin:0 0 0 8px;padding-left:12px;border-left:3px solid #e4e4e7;color:#52525b}</style>
</head><body>${body}</body></html>`;
}

export function plainTextHtml(text: string): string {
  const esc = text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const linked = esc.replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`);
  return `<div style="white-space:pre-wrap">${linked}</div>`;
}

/**
 * An email's HTML made ready to edit in the compose box (quoted in a reply, or a draft opened again): safe, with
 * no page styles that could leak into the app, no positioned boxes, no pictures from other sites, and pictures
 * sent inside the email given as data: addresses (`inline`, by cid).
 */
export function editableHtml(html: string, inline: Record<string, string>): string {
  const { html: safe } = safeMessageHtml(html, { allowRemoteImages: false, cidUrl: (cid) => inline[cid] ?? "" });
  return safe
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<img[^>]*style="display:none"[^>]*>/gi, "")
    .replace(/<img[^>]*src=""[^>]*>/gi, "")
    .replace(/position\s*:\s*(fixed|absolute|sticky|relative)/gi, "position:static")
    .replace(/\s(target|rel)="[^"]*"/gi, "");
}
