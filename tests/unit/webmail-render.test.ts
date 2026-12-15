import { describe, expect, it } from "vitest";
import { messageDocument, plainTextHtml, safeMessageHtml } from "@/lib/webmail/render";

const cidUrl = (cid: string) => `/api/webmail/attachment?c=${encodeURIComponent(cid)}`;

describe("webmail message rendering", () => {
  it("removes scripts, event handlers, forms and frames", () => {
    const { html } = safeMessageHtml(
      `<p onclick="x()">Hi</p><script>alert(1)</script><iframe src="https://e.com"></iframe><form><input></form><a href="javascript:alert(1)">x</a>`,
      { allowRemoteImages: false, cidUrl },
    );
    expect(html).toContain("<p>Hi</p>");
    expect(html).not.toMatch(/script|onclick|iframe|<form|<input|javascript:/i);
  });

  it("holds back pictures from the internet until allowed", () => {
    const src = `<img src="https://tracker.example/p.png" alt="t"><div style="background:url(https://tracker.example/b.png)">x</div>`;
    const blocked = safeMessageHtml(src, { allowRemoteImages: false, cidUrl });
    expect(blocked.blockedImages).toBe(1);
    expect(blocked.html).not.toContain("tracker.example");
    const allowed = safeMessageHtml(src, { allowRemoteImages: true, cidUrl });
    expect(allowed.blockedImages).toBe(0);
    expect(allowed.html).toContain("https://tracker.example/p.png");
  });

  it("loads pictures sent inside the email from the attachment route", () => {
    const { html } = safeMessageHtml(`<img src="cid:logo@x">`, { allowRemoteImages: false, cidUrl });
    expect(html).toContain('src="/api/webmail/attachment?c=logo%40x"');
  });

  it("opens links in a new tab without passing on the page", () => {
    const { html } = safeMessageHtml(`<a href="https://e.com">e</a>`, { allowRemoteImages: false, cidUrl });
    expect(html).toContain('target="_blank"');
    expect(html).toContain("noopener");
  });

  it("gives the reading frame a policy that blocks scripts and outside pictures", () => {
    const doc = messageDocument("<p>x</p>", false);
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain("img-src 'self' data:;");
    expect(messageDocument("", true)).toContain("https:");
  });

  it("escapes plain-text emails and links their addresses", () => {
    const html = plainTextHtml("<b>hi</b> see https://e.com/a");
    expect(html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(html).toContain('<a href="https://e.com/a"');
  });
});
