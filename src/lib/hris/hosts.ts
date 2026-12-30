/** The HRIS has its own address (hris.<domain>); the CRM is on crm.<domain>. Keep in step with HRIS_HOST in next.config.ts. */
export function isHrisHost(host: string | null | undefined): boolean {
  return Boolean(host && /^hris\./i.test(host));
}

/**
 * The address of the HRIS or the CRM, from the address this request came to: the first part of the host is swapped
 * (crm.example.com ⇄ hris.example.com). HRIS_URL and CRM_URL override it; null where it can't be worked out.
 */
export function siblingOrigin(host: string | null | undefined, proto: string | null | undefined, app: "hris" | "crm"): string | null {
  const configured = app === "hris" ? process.env.HRIS_URL : process.env.CRM_URL;
  if (configured) return configured.replace(/\/+$/, "");
  if (!host) return null;
  const [name, port] = host.split(":");
  const parts = name.toLowerCase().split(".");
  if (parts.length < 3 || name.endsWith(".vercel.app")) return null;
  parts[0] = app;
  const scheme = proto === "http" ? "http" : "https";
  return `${scheme}://${parts.join(".")}${port ? `:${port}` : ""}`;
}

/** Whether a sign-in may send the person on to this address: the same site, or another part of the company's domain. */
export function sameCompanySite(url: string, baseUrl: string): boolean {
  try {
    const target = new URL(url);
    const base = new URL(baseUrl);
    if (target.origin === base.origin) return true;
    if (target.protocol !== base.protocol && base.protocol === "https:") return false;
    const parent = (h: string) => h.split(".").slice(-2).join(".");
    return target.hostname.includes(".") && parent(target.hostname) === parent(base.hostname);
  } catch {
    return false;
  }
}
