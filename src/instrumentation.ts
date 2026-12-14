import type { Instrumentation } from "next";

/**
 * Server errors: one JSON line per error on stderr (collected by the container's log driver), and, when
 * ERROR_WEBHOOK_URL is set, a short message to a Teams or Slack incoming webhook so someone sees it.
 * Only the path (no query string), the error message and its digest are sent: never request bodies,
 * cookies or headers, which can hold client data.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const message = err instanceof Error ? err.message : String(err);
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  const path = request.path.split("?")[0];
  const entry = {
    level: "error",
    at: new Date().toISOString(),
    message: message.slice(0, 500),
    digest,
    method: request.method,
    path,
    route: context.routePath,
    type: context.routeType,
  };
  console.error(JSON.stringify(entry));
  const webhook = process.env.ERROR_WEBHOOK_URL;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `LSRE error on ${entry.method} ${path} (${entry.type}): ${entry.message}${digest ? ` [${digest}]` : ""}` }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Reporting must never break the request; the log line above is the record.
  }
};
